package com.poetics.player.realtime

import com.poetics.player.Constants
import com.poetics.player.command.CommandExecutor
import com.poetics.player.network.models.PresenceState
import com.poetics.player.network.models.TelemetryPayload
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant

enum class ConnectionState {
    DISCONNECTED,
    CONNECTING,
    CONNECTED,
    UNAVAILABLE,
}

class RealtimeManager(
    private val secureStorage: SecureStorageReader,
    private val playbackStateSource: PlaybackStateSource,
    private val commandExecutor: CommandExecutor,
    private val channelProvider: RealtimeChannelProvider = SupabaseChannelProvider(),
    private val scope: CoroutineScope = CoroutineScope(SupervisorJob() + Dispatchers.IO),
) {
    private val _connectionState = MutableStateFlow(ConnectionState.DISCONNECTED)
    val connectionState: StateFlow<ConnectionState> = _connectionState.asStateFlow()

    private var channel: ChannelHandle? = null
    private var telemetryJob: Job? = null
    private var commandJob: Job? = null

    suspend fun connect() {
        if (_connectionState.value == ConnectionState.CONNECTED) return

        val deviceId = secureStorage.getDeviceId()
        val organizationId = secureStorage.getOrganizationId()
        val topic = secureStorage.getRtTopic() ?: organizationId?.let { "pods:$it" }
        val accessToken = secureStorage.getRtAccessToken()
        val refreshToken = secureStorage.getRtRefreshToken()
        val expiresAt = secureStorage.getRtExpiresAt()

        if (deviceId == null || topic == null || accessToken == null || refreshToken == null || expiresAt == null) {
            _connectionState.value = ConnectionState.UNAVAILABLE
            return
        }

        _connectionState.value = ConnectionState.CONNECTING
        val appliedToken = channelProvider.importSession(accessToken, refreshToken, expiresAt)
        channelProvider.setRealtimeAuth(appliedToken)

        val handle = channelProvider.channel(topic, deviceId)
        handle.subscribe()
        handle.track(presencePayload(deviceId, secureStorage.getPodId(), playbackStateSource.nextTelemetrySeq()))
        channel = handle
        _connectionState.value = ConnectionState.CONNECTED

        commandJob?.cancel()
        commandJob = scope.launch {
            handle.commandFlow(deviceId).collectLatest { command ->
                commandExecutor.execute(
                    com.poetics.player.network.models.Command(
                        id = command.id,
                        deviceId = command.deviceId,
                        command = command.command,
                        payload = command.payload,
                    )
                )
            }
        }

        telemetryJob?.cancel()
        telemetryJob = scope.launch {
            while (true) {
                broadcastTelemetry()
                kotlinx.coroutines.delay(
                    if (playbackStateSource.playbackState.value.wireValue == "playing") {
                        Constants.TELEMETRY_BROADCAST_MS
                    } else {
                        Constants.HEARTBEAT_INTERVAL_MS
                    }
                )
            }
        }
    }

    suspend fun disconnect() {
        telemetryJob?.cancel()
        commandJob?.cancel()
        channel?.unsubscribe()
        channel = null
        _connectionState.value = ConnectionState.DISCONNECTED
    }

    suspend fun broadcastTelemetry() {
        val handle = channel ?: return
        val deviceId = secureStorage.getDeviceId() ?: return
        val podId = secureStorage.getPodId()
        playbackStateSource.updatePosition()
        val telemetrySeq = playbackStateSource.nextTelemetrySeq()
        handle.broadcast("telemetry", telemetryPayload(deviceId, podId, telemetrySeq))
        handle.track(presencePayload(deviceId, podId, telemetrySeq))
    }

    private fun presencePayload(deviceId: String, podId: String?, telemetrySeq: Long) = buildJsonObject {
        put("device_id", deviceId)
        put("pod_id", podId)
        put("playback_state", playbackStateSource.playbackState.value.wireValue)
        put("boot_id", playbackStateSource.bootId)
        put("telemetry_seq", telemetrySeq)
        put("updated_at", Instant.now().toString())
    }

    private fun telemetryPayload(deviceId: String, podId: String?, telemetrySeq: Long) = buildJsonObject {
        val now = Instant.now().toString()
        put("device_id", deviceId)
        put("pod_id", podId)
        put("playback_state", playbackStateSource.playbackState.value.wireValue)
        put("playback_position_seconds", playbackStateSource.positionSeconds.value)
        put("playback_duration_seconds", playbackStateSource.durationSeconds.value)
        put("playback_position_ms", playbackStateSource.positionMs.value)
        put("playback_duration_ms", playbackStateSource.durationMs.value)
        put("current_experience_id", playbackStateSource.currentExperienceId.value)
        put("subtitle_tracks", buildJsonArray {
            playbackStateSource.reportableSubtitleTracks().forEach(::add)
        })
        put("boot_id", playbackStateSource.bootId)
        put("telemetry_seq", telemetrySeq)
        put("device_monotonic_ms", playbackStateSource.positionMs.value)
        put("heartbeat_at", now)
        put("received_at", now)
    }
}