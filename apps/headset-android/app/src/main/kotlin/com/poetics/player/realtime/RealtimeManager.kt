package com.poetics.player.realtime

import android.content.Context
import android.util.Log
import com.poetics.player.Constants
import com.poetics.player.command.CommandExecutor
import com.poetics.player.data.SecureStorage
import com.poetics.player.network.ApiService
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.playback.PlaybackState
import com.poetics.player.service.HeartbeatService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.TimeoutCancellationException
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.sync.Mutex
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.put
import java.time.Instant
import java.time.ZoneOffset
import java.time.format.DateTimeFormatter

/**
 * Manages the Supabase Realtime channel for instant command delivery,
 * presence tracking, and broadcast telemetry.
 *
 * This is the "fast path" layer (headset-realtime-spec.md). It never replaces
 * heartbeat polling — if Realtime is unavailable, everything works via the
 * heartbeat loop in HeartbeatService.
 *
 * Channel: pods:{organization_id} (private, auth'd by device session)
 *
 * Events:
 *   - Presence: track device_id, pod_id, playback_state, battery_percent
 *   - Broadcast up (telemetry): push every 1s while playing, on state change otherwise
 *   - Broadcast down (command): instant command delivery, filtered by device_id
 */
class RealtimeManager(
    private val secureStorage: SecureStorageReader,
    private val playbackManager: PlaybackStateSource,
    private val commandExecutor: CommandExecutor,
    private val apiService: ApiService,
    private val batteryInfoProvider: BatteryInfoProvider,
    private val channelProvider: RealtimeChannelProvider,
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
) {
    /**
     * Convenience constructor for production use — creates Android-based providers from [Context].
     */
    constructor(
        context: Context,
        secureStorage: SecureStorage,
        playbackManager: PlaybackManager,
        commandExecutor: CommandExecutor,
        apiService: ApiService,
    ) : this(
        secureStorage = secureStorage as SecureStorageReader,
        playbackManager = playbackManager as PlaybackStateSource,
        commandExecutor = commandExecutor,
        apiService = apiService,
        batteryInfoProvider = AndroidBatteryInfoProvider(context),
        channelProvider = SupabaseChannelProvider(),
    )

    private var channel: ChannelHandle? = null
    private var telemetryTickerJob: Job? = null
    private var telemetryStateJob: Job? = null
    private var commandJob: Job? = null
    private var presenceJob: Job? = null

    /** Guards connect() against concurrent invocations (e.g. screen-on + heartbeat firing simultaneously). */
    private val connectMutex = Mutex()

    /**
     * Dedicated scope for command ack HTTP calls — completely independent of [scope]
     * so that Ktor's attachToUserJob cannot latch onto any cancellable parent and kill
     * an in-flight ack when HeartbeatService restarts its loop.
     */
    private val ackScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)

    // Reconnect backoff state — reset on successful connect.
    private val _connectAttempts = MutableStateFlow(0)
    val connectAttempts: StateFlow<Int> = _connectAttempts.asStateFlow()
    private val connectBackoffMs get() = when (_connectAttempts.value) {
        0    -> 0L
        1    -> 5_000L
        2    -> 10_000L
        3    -> 20_000L
        else -> 60_000L  // max 60s backoff
    }

    private val _connectionState = MutableStateFlow(ConnectionState.DISCONNECTED)
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()

    /** Emitted when a Realtime auth error occurs (session expired/revoked). */
    private val _realtimeAuthFailure = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val realtimeAuthFailure: SharedFlow<Unit> = _realtimeAuthFailure.asSharedFlow()

    private var deviceId: String? = null
    private var podId: String? = null
    private var organizationId: String? = null

    /**
     * Connect to the Realtime channel.
     * Call after pairing (or on app start if session is stored).
     */
    suspend fun connect() {
        // Don't reconnect if already connected
        if (_connectionState.value == ConnectionState.CONNECTED) {
            Log.d(TAG, "connect() — already CONNECTED, skipping")
            return
        }

        // Prevent concurrent connect attempts (e.g. screen-on + heartbeat-triggered reconnect
        // firing simultaneously). Only one coroutine proceeds; others skip immediately.
        if (!connectMutex.tryLock()) {
            Log.d(TAG, "connect() — already in progress, skipping concurrent call")
            return
        }
        // Apply backoff delay before retrying (0ms on first attempt)
        val backoffMs = connectBackoffMs
        if (backoffMs > 0) {
            Log.i(TAG, "connect() — backoff delay ${backoffMs}ms (attempt #${_connectAttempts.value})")
            delay(backoffMs)
        }

        try {
            _connectionState.value = ConnectionState.CONNECTING
            Log.i(TAG, "connect() — starting (attempt #${_connectAttempts.value + 1})")
            withTimeout(CONNECT_TIMEOUT_MS) {
                // ── Step 1: Load stored credentials ─────────────
                deviceId       = secureStorage.getDeviceId()
                podId          = secureStorage.getPodId()
                organizationId = secureStorage.getOrganizationId()
                val storedTopic = secureStorage.getRtTopic()
                val fallbackTopic = organizationId?.let { "pods:$it" }
                val topic = storedTopic ?: fallbackTopic

                val accessToken  = secureStorage.getRtAccessToken()
                val refreshToken = secureStorage.getRtRefreshToken()
                val expiresAt    = secureStorage.getRtExpiresAt()

                if (storedTopic != null && fallbackTopic != null && storedTopic != fallbackTopic) {
                    Log.w(TAG, "connect() — stored realtime topic differs from organization-derived topic: stored=$storedTopic fallback=$fallbackTopic")
                }

                val expiresInStr = expiresAt?.let { "${it - System.currentTimeMillis() / 1000L}s" } ?: "unknown"
                Log.i(TAG, "connect() — credentials: " +
                    "deviceId=${deviceId?.take(8)}, orgId=${organizationId?.take(8)}, topic=${topic ?: "NULL"}, " +
                    "accessToken=${if (accessToken != null) "present(len=${accessToken.length})" else "NULL"}, " +
                    "refreshToken=${if (refreshToken != null) "present" else "NULL"}, " +
                    "expiresAt=${expiresAt ?: "NULL"} (remaining: $expiresInStr)")

                if (accessToken == null || refreshToken == null || deviceId == null || topic == null) {
                    Log.w(TAG, "connect() — missing credentials " +
                        "(accessToken=${accessToken != null}, refreshToken=${refreshToken != null}, " +
                        "deviceId=${deviceId != null}, topic=${topic != null}) → UNAVAILABLE (poll-only mode)")
                    _connectionState.value = ConnectionState.UNAVAILABLE
                    return@withTimeout
                }

                // ── Step 2: Import session + refresh if expired ──
                Log.i(TAG, "connect() — calling importSession()")
                val importedSession = channelProvider.importSession(
                    accessToken  = accessToken,
                    refreshToken = refreshToken,
                    expiresAt    = expiresAt ?: (System.currentTimeMillis() / 1000L),
                )
                Log.i(TAG, "[AUTH] setSession ok")

                channelProvider.setRealtimeAuth(importedSession.accessToken)
                Log.i(TAG, "[RT] setAuth ok")

                runCatching {
                    (secureStorage as? RealtimeSessionStore)?.storeRealtimeSession(
                        accessToken = importedSession.accessToken,
                        refreshToken = importedSession.refreshToken,
                        expiresAt = importedSession.expiresAt,
                        topic = topic,
                    )
                }.onFailure { error ->
                    Log.w(TAG, "connect() — failed to persist refreshed realtime session", error)
                }

                // ── Step 3: Create channel ───────────────────────
                Log.i(TAG, "connect() — creating channel: $topic")
                val ch = channelProvider.channel(topic, deviceId!!)
                channel = ch

                // ── Step 4: Subscribe to broadcast commands ──────
                subscribeToCommands(ch)

                // ── Step 5: Subscribe to channel (WebSocket) ─────
                Log.i(TAG, "[RT] subscribing to $topic")
                try {
                    ch.subscribe()
                    Log.i(TAG, "[RT] subscribe status: SUBSCRIBED")
                } catch (e: Exception) {
                    Log.e(TAG, "[RT] subscribe status: ${classifySubscribeFailure(e)}", e)
                    throw e
                }

                // ── Step 6: Track presence ───────────────────────
                trackPresenceWithRetry(ch)

                // ── Step 7: Send initial telemetry ───────────────
                broadcastTelemetry(ch, source = "initial_connect")

                // ── Step 8: Start auto-presence + telemetry ──────
                startPresenceAutoUpdate(ch)
                startTelemetryBroadcast(ch)

                _connectAttempts.value = 0
                _connectionState.value = ConnectionState.CONNECTED
                HeartbeatService.realtimeActive = true
                Log.i(TAG, "connect() — CONNECTED ✓ topic=$topic")
            }

        } catch (e: TimeoutCancellationException) {
            _connectAttempts.value++
            cleanupFailedConnection()
            Log.e(TAG, "connect() — TIMED OUT after ${CONNECT_TIMEOUT_MS}ms", e)
            _connectionState.value = ConnectionState.DISCONNECTED
            HeartbeatService.realtimeActive = false

        } catch (e: Exception) {
            _connectAttempts.value++
            cleanupFailedConnection()
            Log.e(TAG, "connect() — FAILED (attempt #${_connectAttempts.value}): ${e::class.simpleName}: ${e.message}", e)
            _connectionState.value = ConnectionState.DISCONNECTED
            HeartbeatService.realtimeActive = false

            // Check if this is an auth-related failure (session revoked / refresh failed)
            val message = e.message?.lowercase() ?: ""
            if ("auth" in message || "unauthorized" in message || "403" in message
                || "jwt" in message || "token" in message || "expired" in message
                || "refresh" in message || "invalid_grant" in message) {
                Log.w(TAG, "connect() — auth failure detected — emitting realtimeAuthFailure event")
                _realtimeAuthFailure.tryEmit(Unit)
            }
            // Fall back to heartbeat-only — no crash, no tight retry here.
            // HeartbeatService.shouldReconnectRealtime() will schedule next attempt
            // with the backoff delay applied at the top of this function.
        } finally {
            connectMutex.unlock()
        }
    }

    private suspend fun cleanupFailedConnection() {
        disconnect()
    }

    /**
     * Disconnect cleanly (screen off, unpair, or shutdown).
     * Untracking presence happens implicitly when the channel is unsubscribed.
     */
    suspend fun disconnect() {
        telemetryTickerJob?.cancel()
        telemetryStateJob?.cancel()
        commandJob?.cancel()
        presenceJob?.cancel()
        val staleChannel = channel
        channel = null
        withContext(NonCancellable) {
            try {
                staleChannel?.unsubscribe()
            } catch (e: Exception) {
                Log.w(TAG, "Error unsubscribing", e)
            }
        }
        _connectionState.value = ConnectionState.DISCONNECTED
        HeartbeatService.realtimeActive = false
    }

    /**
     * Called when the screen turns off (§4).
     * Cleanly disconnects — presence auto-expires on the server side.
     */
    fun onScreenOff() {
        Log.i(TAG, "Screen OFF — disconnecting Realtime")
        _connectionState.value = ConnectionState.DISCONNECTED
        HeartbeatService.realtimeActive = false
        scope.launch { disconnect() }
    }

    /**
     * Called when the screen turns on (§4).
     * Re-imports session and re-subscribes to the channel.
     * This forces a fresh socket after headset wake so we do not depend on
     * the previous connection surviving sleep.
     */
    suspend fun onScreenOn() {
        Log.i(TAG, "Screen ON — reconnecting Realtime")
        disconnect()
        connect()
    }

    /**
     * Explicit reconnect path for callers that want a fresh channel/subscription
     * without relying on the previous socket state.
     */
    suspend fun reconnect() {
        disconnect()
        connect()
    }

    /**
     * Full teardown — call on unpair or app destroy.
     */
    fun destroy() {
        runBlocking(NonCancellable + Dispatchers.IO) {
            disconnect()
        }
        scope.cancel()
        ackScope.cancel()
    }

    // ── Broadcast down: commands ─────────────────────────────

    private fun subscribeToCommands(ch: ChannelHandle) {
        val devId = deviceId ?: return
        commandJob = ch.commandFlow(devId)
            .onEach { broadcastCmd ->
                Log.i(TAG, "Realtime command: ${broadcastCmd.command} (${broadcastCmd.id})")
                val token = secureStorage.getDeviceToken() ?: return@onEach

                // Convert BroadcastCommand to the standard Command model
                val command = com.poetics.player.network.models.Command(
                    id          = broadcastCmd.id,
                    command     = broadcastCmd.command,
                    payload     = broadcastCmd.payload,
                    requestedAt = null,
                )

                // Fire the ack in a fully independent scope so Ktor's attachToUserJob
                // cannot attach to any cancellable parent (HeartbeatService restart,
                // command flow teardown, etc.).
                ackScope.launch {
                    commandExecutor.executeAndAck(command, token)
                }
            }
            .launchIn(scope)
    }

    // ── Presence ────────────────────────────────────────────

    private suspend fun trackPresence(ch: ChannelHandle) {
        val currentDeviceId = deviceId ?: run {
            Log.w(TAG, "trackPresence() — missing deviceId, skipping")
            return
        }
        val battery = getBatteryInfo()
        val state = buildJsonObject {
            put("device_id", currentDeviceId)
            podId?.let { put("pod_id", it) }
            put("playback_state", playbackManager.playbackState.value.wireValue)
            if (playbackManager.playbackState.value.isPlaybackActive()) {
                put("playback_position_seconds", playbackManager.positionSeconds.value)
                put("playback_duration_seconds", playbackManager.durationSeconds.value)
                playbackManager.currentExperienceId.value?.let { put("current_experience_id", it) }
            }
            battery.percent?.let { put("battery_percent", it) }
            put("updated_at", nowIso())
        }
        ch.track(state)
        Log.i(TAG, "[RT] presence track result: ok state=${playbackManager.playbackState.value.wireValue}")
    }

    private suspend fun trackPresenceWithRetry(ch: ChannelHandle) {
        repeat(PRESENCE_TRACK_MAX_ATTEMPTS) { attemptIndex ->
            try {
                trackPresence(ch)
                return
            } catch (error: IllegalStateException) {
                val attemptNumber = attemptIndex + 1
                val isTransientSubscribeRace =
                    error.message?.contains("only track your presence after subscribing", ignoreCase = true) == true
                if (!isTransientSubscribeRace || attemptNumber >= PRESENCE_TRACK_MAX_ATTEMPTS) {
                    throw error
                }
                Log.w(
                    TAG,
                    "trackPresenceWithRetry() — subscribe/presence race on attempt #$attemptNumber, retrying",
                    error,
                )
                delay(PRESENCE_TRACK_RETRY_DELAY_MS)
            }
        }
    }

    /**
     * Auto-update presence whenever playback state changes (§4).
     * Launches a coroutine that collects playbackState and re-tracks.
     */
    /**
     * Auto-update presence whenever playback state changes.
     * Uses the live [channel] field (not the captured [ch] closure) so that after
     * a reconnect the new channel is used automatically.
     */
    private fun startPresenceAutoUpdate(ch: ChannelHandle) {
        presenceJob = playbackManager.playbackState
            .onEach {
                Log.d(TAG, "Playback state changed to ${it.wireValue} — updating presence")
                // Always read the current live channel, not the captured closure.
                val currentChannel = channel
                if (currentChannel == null) {
                    Log.w(TAG, "startPresenceAutoUpdate — no live channel, skipping presence update")
                    return@onEach
                }
                try {
                    trackPresenceWithRetry(currentChannel)
                } catch (e: Exception) {
                    Log.w(TAG, "startPresenceAutoUpdate — trackPresence failed: ${e.message}")
                }
            }
            .launchIn(scope)
    }

    // ── Broadcast up: telemetry ─────────────────────────────

    /**
     * Start telemetry broadcasting per §5:
     *   - Push every 1s while playing (ticker coroutine)
     *   - Push immediately on state change when not playing (reactive coroutine)
     */
    private fun startTelemetryBroadcast(ch: ChannelHandle) {
        // Ticker: runs every 1s while playing, pauses otherwise
        telemetryTickerJob = scope.launch {
            while (isActive) {
                try {
                    val currentChannel = channel
                    val state = playbackManager.playbackState.value
                    if (state == PlaybackState.PLAYING) {
                        if (currentChannel != null) {
                            broadcastTelemetry(currentChannel)
                        } else {
                            Log.w(TAG, "Telemetry ticker: no live channel, skipping")
                        }
                        delay(Constants.TELEMETRY_BROADCAST_MS)
                    } else {
                        delay(Constants.TELEMETRY_BROADCAST_MS)
                    }
                } catch (e: Exception) {
                    Log.w(TAG, "Telemetry ticker failed: ${e.message}")
                    delay(Constants.HEARTBEAT_INTERVAL_MS)
                }
            }
        }

        // Reactive: push immediately on every state change
        telemetryStateJob = playbackManager.playbackState
            .onEach {
                val currentChannel = channel
                if (currentChannel == null) {
                    Log.w(TAG, "Telemetry state-change: no live channel, skipping")
                    return@onEach
                }
                try {
                    broadcastTelemetry(currentChannel)
                } catch (e: Exception) {
                    Log.w(TAG, "Telemetry state-change broadcast failed: ${e.message}")
                }
            }
            .launchIn(scope)
    }

    /**
     * Build and send a single telemetry broadcast with the full payload from §5.
     */
    private suspend fun broadcastTelemetry(ch: ChannelHandle, source: String = "state_change") {
        val currentDeviceId = deviceId ?: run {
            Log.w(TAG, "broadcastTelemetry() — missing deviceId, skipping")
            return
        }
        // Refresh position from the VR bridge (or ExoPlayer) before reading.
        // Without this, positionSeconds only updates on the 5s heartbeat tick,
        // causing the dashboard timeline to appear stuck between heartbeats.
        refreshPlaybackPosition()

        val state = playbackManager.playbackState.value
        val battery = getBatteryInfo()
        val subtitleTracks = playbackManager.reportableSubtitleTracks()

        val payload = buildJsonObject {
            put("device_id", currentDeviceId)
            podId?.let { put("pod_id", it) }
            put("playback_state", state.wireValue)
            if (state.isPlaybackActive()) {
                put("playback_position_seconds", playbackManager.positionSeconds.value)
                put("playback_duration_seconds", playbackManager.durationSeconds.value)
                playbackManager.currentExperienceId.value?.let { put("current_experience_id", it) }
            }
            battery.percent?.let { put("battery_percent", it) }
            battery.isCharging?.let { put("is_charging", it) }
            battery.temperatureCelsius?.let { put("temperature_celsius", it) }
            put("subtitle_tracks", buildJsonArray {
                subtitleTracks.forEach { add(JsonPrimitive(it)) }
            })
            put("heartbeat_at", nowIso())
        }

        Log.d(
            TAG,
            "broadcastTelemetry: state=${state.wireValue}, " +
                "pos=${playbackManager.positionSeconds.value}s, " +
                "dur=${playbackManager.durationSeconds.value}s, " +
                "experience=${playbackManager.currentExperienceId.value ?: "null"}",
        )
        ch.broadcast(event = "telemetry", payload)
        Log.i(TAG, "[RT] telemetry send result: ok source=$source state=${state.wireValue}")
        Log.d(TAG, "broadcastTelemetry: sent ✓")
    }

    private suspend fun refreshPlaybackPosition() {
        try {
            withContext(Dispatchers.Main) { playbackManager.updatePosition() }
        } catch (_: IllegalStateException) {
            playbackManager.updatePosition()
        }
    }

    // ── Helpers ──────────────────────────────────────────────

    private fun getBatteryInfo(): BatteryInfo = batteryInfoProvider.getBatteryInfo()

    private fun nowIso(): String {
        return DateTimeFormatter.ISO_INSTANT.format(Instant.now().atOffset(ZoneOffset.UTC))
    }

    companion object {
        private const val TAG = "RealtimeManager"
        private const val CONNECT_TIMEOUT_MS = 15_000L
        private const val PRESENCE_TRACK_MAX_ATTEMPTS = 3
        private const val PRESENCE_TRACK_RETRY_DELAY_MS = 250L
    }

    private fun classifySubscribeFailure(error: Throwable): String {
        val message = error.message?.lowercase() ?: return "OTHER"
        return when {
            error is TimeoutCancellationException -> "TIMED_OUT"
            "timed out" in message || "timeout" in message -> "TIMED_OUT"
            "unauthorized" in message || "403" in message || "channel" in message || "auth" in message -> "CHANNEL_ERROR"
            else -> "OTHER"
        }
    }
}

private fun PlaybackState.isPlaybackActive(): Boolean {
    return this == PlaybackState.LOADING || this == PlaybackState.PLAYING || this == PlaybackState.PAUSED
}

enum class ConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    UNAVAILABLE,  // no Realtime session (pair-device returned null realtime block)
}
