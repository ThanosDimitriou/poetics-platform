package com.poetics.player.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service

import android.content.Context
import android.content.Intent

import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import com.poetics.player.Constants
import com.poetics.player.PoeticsApp
import com.poetics.player.R
import com.poetics.player.network.AuthException
import com.poetics.player.network.models.Command
import com.poetics.player.network.models.HeartbeatRequest
import com.poetics.player.network.models.HeartbeatResponse
import com.poetics.player.network.models.KioskConfig
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.IdleLobbyBridge
import com.poetics.player.playback.PlaybackState
import com.poetics.player.realtime.ConnectionState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.withContext
import kotlin.math.min

/**
 * Foreground service running the 5-second heartbeat loop.
 *
 * Responsibilities:
 *   - Collect battery + playback telemetry
 *   - POST /device-heartbeat every 5s (or 10s when Realtime is active)
 *   - Process pending_commands from the response
 *   - Handle kiosk auto-play on wake
 *   - Pause heartbeats when screen off; resume on wake
 *   - Exponential backoff on failure (capped at 30s)
 *   - Emit auth failure events (401 → re-pair)
 */
class HeartbeatService : Service() {

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var heartbeatJob: Job? = null
    private var connectionHeartbeatJob: Job? = null

    companion object { // keep a weak ref so onAppResume can restart the loop
        private var heartbeatJobRef: Job? = null
        private var heartbeatServiceRef: HeartbeatService? = null
        var screenOn = true  // moved here so onAppPause/Resume (companion funs) can write it
        private const val TAG = "HeartbeatService"
        private const val NOTIFICATION_ID = 1
        private const val CHANNEL_ID = "poetics_heartbeat"
        private const val ACTION_HEADSET_SLEEP = "com.poetics.player.action.HEADSET_SLEEP"
        private const val ACTION_HEADSET_WAKE = "com.poetics.player.action.HEADSET_WAKE"
        private const val ACTION_APP_VISIBLE = "com.poetics.player.action.APP_VISIBLE"
        private const val ACTION_APP_HIDDEN = "com.poetics.player.action.APP_HIDDEN"

        // Managers are app-scoped singletons on PoeticsApp.
        // These accessors replace the old mutable vars that were set from Compose recomposition.
        private val playbackManager get() = PoeticsApp.instance.playbackManager
        private val apiService get() = PoeticsApp.instance.apiService
        private val commandExecutor get() = PoeticsApp.instance.commandExecutor
        private val secureStorage get() = PoeticsApp.instance.secureStorage
        private val realtimeManager get() = PoeticsApp.instance.realtimeManager
        var realtimeActive: Boolean = false
        var immersiveLaunchInProgress: Boolean = false

        // Observable events
        private val _authFailure = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
        val authFailure: SharedFlow<Unit> = _authFailure.asSharedFlow()

        private val _lastHeartbeatResponse = MutableStateFlow<HeartbeatResponse?>(null)
        val lastHeartbeatResponse: StateFlow<HeartbeatResponse?> = _lastHeartbeatResponse.asStateFlow()

        private val _lastKiosk = MutableStateFlow<KioskConfig?>(null)
        val lastKiosk: StateFlow<KioskConfig?> = _lastKiosk.asStateFlow()

        private val _lastHeartbeatError = MutableStateFlow<String?>(null)
        val lastHeartbeatError: StateFlow<String?> = _lastHeartbeatError.asStateFlow()

        // Kiosk auto-play tracking
        private var lastKioskExperienceId: String? = null
        private var kioskArmedForWake = false
        private var kioskReplayPending = false
        private var finishedStateObserved = false
        private var immediateHeartbeatJob: Job? = null
        private val playbackCommands = setOf("launch", "stop", "pause")

        /**
         * Pure decision function: should we attempt a Realtime reconnect?
         * Extracted for testability (HeartbeatService itself needs Android Service context).
         */
        fun shouldReconnectRealtime(
            realtimeEnabled: Boolean?,
            realtimeActive: Boolean,
            isDeviceInteractive: Boolean,
        ): Boolean {
            return realtimeEnabled == true && !realtimeActive && isDeviceInteractive
        }

        fun shouldPrioritizeKiosk(
            isFirstAfterWake: Boolean,
            kiosk: KioskConfig?,
            lastAutoPlayedExperienceId: String?,
        ): Boolean {
            if (kiosk?.enabled != true) return false
            val experienceId = kiosk.experienceId
            return !kiosk.videoFileName.isNullOrBlank() &&
                    !experienceId.isNullOrBlank() &&
                    (isFirstAfterWake || experienceId != lastAutoPlayedExperienceId)
        }

        fun shouldSuppressCommandForKioskWake(command: String): Boolean {
            return command in playbackCommands
        }

        fun shouldStopPlaybackOnNonInteractive(
            isLaunchingImmersive: Boolean,
            playbackState: PlaybackState?,
            isImmersivePlaybackActive: Boolean = false,
        ): Boolean {
            val isProtectedState = playbackState == PlaybackState.LOADING ||
                    (isImmersivePlaybackActive &&
                            (playbackState == PlaybackState.PLAYING || playbackState == PlaybackState.PAUSED))
            return !(isLaunchingImmersive || isProtectedState)
        }

        /**
         * Called from MainActivity.onPause() — fires reliably on Quest when the
         * headset is put to sleep (power button or proximity sensor).
         * ACTION_SCREEN_OFF does NOT reach apps on Quest OS.
         */
        fun onAppPause() {
            Log.i(TAG, "App paused (headset sleep) — pausing heartbeat")
            val state = playbackManager.playbackState.value
            if (immersiveLaunchInProgress || state == PlaybackState.LOADING) {
                Log.i(TAG, "Ignoring app pause during immersive launch")
                return
            }
            screenOn = false
            kioskArmedForWake = true
            kioskReplayPending = true
            playbackManager.stop()
            realtimeManager.onScreenOff()
        }

        /**
         * Called from MainActivity.onResume() — fires reliably on Quest wake.
         */
        fun onAppResume() {
            Log.i(TAG, "App resumed (headset wake) — resuming heartbeat")
            if (!screenOn) {
                kioskReplayPending = true
            }
            screenOn = true
            heartbeatServiceRef?.startHeartbeatLoop()
            heartbeatServiceRef?.pushIdleLobbyStatus()
            // Use the service's own scope instead of creating an orphan CoroutineScope.
            heartbeatServiceRef?.scope?.launch(Dispatchers.Main) {
                realtimeManager.onScreenOn()
            }
        }

        /**
         * Called when a foreground app surface becomes visible while the headset is
         * already awake (e.g. LobbyActivity taking focus after pairing).
         *
         * This should refresh heartbeat/UI state without forcing another realtime
         * reconnect unless we were previously marked as sleeping.
         */
        fun onAppVisible() {
            Log.i(TAG, "App visible — refreshing heartbeat without forced wake reconnect")
            screenOn = true
            heartbeatServiceRef?.startHeartbeatLoop()
            heartbeatServiceRef?.pushIdleLobbyStatus()
        }

        fun bringMainActivityToFront(context: Context) {
            val intent = Intent().apply {
                setClassName(context, "com.poetics.player.ui.MainActivity")
                addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK or
                            Intent.FLAG_ACTIVITY_CLEAR_TOP or
                            Intent.FLAG_ACTIVITY_SINGLE_TOP
                )
            }
            context.startActivity(intent)
        }

        fun signalHeadsetSleep(context: Context) {
            val intent = Intent(context, HeartbeatService::class.java).apply {
                action = ACTION_HEADSET_SLEEP
            }
            context.startForegroundService(intent)
        }

        fun signalHeadsetWake(context: Context) {
            val intent = Intent(context, HeartbeatService::class.java).apply {
                action = ACTION_HEADSET_WAKE
            }
            context.startForegroundService(intent)
        }

        fun signalAppVisible(context: Context) {
            val intent = Intent(context, HeartbeatService::class.java).apply {
                action = ACTION_APP_VISIBLE
            }
            context.startForegroundService(intent)
        }

        fun signalAppHidden(context: Context) {
            val intent = Intent(context, HeartbeatService::class.java).apply {
                action = ACTION_APP_HIDDEN
            }
            context.startForegroundService(intent)
        }
    }


    // ── Service lifecycle ───────────────────────────────────

    override fun onCreate() {
        super.onCreate()
        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
        heartbeatServiceRef = this
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_APP_HIDDEN -> {
                onAppPause()
                startImmediateHeartbeatOnStateChange()
                return START_STICKY
            }
            ACTION_APP_VISIBLE -> {
                onAppVisible()
                startImmediateHeartbeatOnStateChange()
                return START_STICKY
            }
            ACTION_HEADSET_SLEEP -> {
                onAppPause()
                startImmediateHeartbeatOnStateChange()
                return START_STICKY
            }
            ACTION_HEADSET_WAKE -> {
                kioskReplayPending = true
                bringMainActivityToFront(applicationContext)
                onAppResume()
                startImmediateHeartbeatOnStateChange()
                return START_STICKY
            }
        }

        startHeartbeatLoop()
        startImmediateHeartbeatOnStateChange()
        startImmediateHeartbeatOnConnectionChange()
        return START_STICKY
    }

    override fun onDestroy() {
        heartbeatJob?.cancel()
        immediateHeartbeatJob?.cancel()
        connectionHeartbeatJob?.cancel()
        scope.cancel()
        heartbeatServiceRef = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    // ── Heartbeat loop ──────────────────────────────────────

    private fun startHeartbeatLoop() {
        heartbeatJob?.cancel()
        heartbeatJob = scope.launch {
            heartbeatJobRef = this.coroutineContext[Job]
            var backoffMs = Constants.HEARTBEAT_INTERVAL_MS
            var isFirstAfterWake = kioskArmedForWake

            while (true) {
                val interactive = isDeviceInteractive()
                if (!interactive) {
                    if (screenOn) {
                        Log.i(TAG, "PowerManager reports non-interactive — arming kiosk replay")
                    }
                    if (!shouldStopPlaybackOnNonInteractive(
                            isLaunchingImmersive = playbackManager.isLaunchingImmersive || immersiveLaunchInProgress,
                            playbackState = playbackManager.playbackState.value,
                            isImmersivePlaybackActive = playbackManager.videoFormat.value.usesImmersiveActivity,
                        )) {
                        Log.d(TAG, "Skipping stop during immersive launch while device reports non-interactive")
                        delay(Constants.HEARTBEAT_INTERVAL_MS)
                        continue
                    }
                    if (screenOn) {
                        // First detection of sleep — stop playback and arm kiosk replay
                        screenOn = false
                        kioskArmedForWake = true
                        kioskReplayPending = true
                        withContext(Dispatchers.Main) {
                            playbackManager.stop()
                        }
                        delay(Constants.HEARTBEAT_INTERVAL_MS)
                        continue
                    }
                    // Already sleeping — fall through to send heartbeat so kiosk
                    // config can arrive and trigger replay when the user wakes.
                }
                if (!screenOn) {
                    Log.i(TAG, "PowerManager reports interactive — wake detected, kiosk replay pending")
                    screenOn = true
                    kioskReplayPending = true
                    isFirstAfterWake = true
                }

                val state = playbackManager.playbackState.value
                val isPlaying = state == PlaybackState.PLAYING || state == PlaybackState.PAUSED
                val isPlaybackActive =
                    state == PlaybackState.LOADING || state == PlaybackState.PLAYING || state == PlaybackState.PAUSED

                val interval = when {
                    isPlaybackActive -> Constants.HEARTBEAT_PLAYBACK_MS
                    realtimeActive && !isPlaying -> Constants.HEARTBEAT_RELAXED_MS
                    else -> Constants.HEARTBEAT_INTERVAL_MS
                }

                try {
                    // Update playback position (on Main thread — ExoPlayer requirement) before sending heartbeat
                    withContext(Dispatchers.Main) {
                        playbackManager.updatePosition()
                    }

                    val response = sendHeartbeat()
                    if (response != null) {
                        backoffMs = interval  // reset backoff on success
                        _lastHeartbeatResponse.value = response
                        _lastHeartbeatError.value = null

                        val pm = playbackManager
                        val ce = commandExecutor
                        val ss = secureStorage

                        val shouldPrioritizeKiosk = shouldPrioritizeKiosk(
                            isFirstAfterWake || kioskReplayPending,
                            response.kiosk,
                            lastKioskExperienceId,
                        )
                        response.kiosk?.let { kiosk ->
                            _lastKiosk.value = kiosk
                            if (!kiosk.enabled) {
                                lastKioskExperienceId = null
                                kioskReplayPending = false
                            }
                            if (shouldPrioritizeKiosk) {
                                val started = withContext(Dispatchers.Main) {
                                    handleKioskWake(kiosk)
                                }
                                if (started) {
                                    kioskReplayPending = false
                                }
                            }
                        }
                        if (isFirstAfterWake && response.kiosk != null) {
                            isFirstAfterWake = false
                            kioskArmedForWake = false
                        }

                        if (response.pendingCommands.isNotEmpty()) {
                            val token = ss.getDeviceToken()
                            if (token != null) {
                                val suppressedCommands = suppressedCommandsForKioskWake(
                                    response.pendingCommands,
                                    shouldPrioritizeKiosk,
                                )
                                if (suppressedCommands.isNotEmpty()) {
                                    ce.ackCommandsWithoutExecution(suppressedCommands, token)
                                }

                                val commandsToProcess = commandsForThisHeartbeat(
                                    response.pendingCommands,
                                    shouldPrioritizeKiosk,
                                )
                                if (commandsToProcess.isNotEmpty()) {
                                    withContext(Dispatchers.Main) {
                                        ce.processCommands(commandsToProcess, token)
                                    }
                                }
                            }
                        }

                        // Transition finished → idle only after observing FINISHED on two consecutive ticks.
                        // This prevents a queued intro→main relaunch from being torn down during the handoff.
                        if (pm.playbackState.value == PlaybackState.FINISHED) {
                            if (finishedStateObserved) {
                                withContext(Dispatchers.Main) {
                                    pm.stop()
                                }
                            }
                            finishedStateObserved = true
                        } else {
                            finishedStateObserved = false
                        }

                        // Check realtime_enabled — if available but not connected, try connecting (§2.1)
                        Log.d(TAG, "Heartbeat response: realtime_enabled=${response.realtimeEnabled}, realtimeActive=$realtimeActive")
                        if (shouldReconnectRealtime(response.realtimeEnabled, realtimeActive, interactive)) {
                            Log.i(TAG, "realtime_enabled=true but not connected — attempting Realtime connect")
                            realtimeManager.let { rm ->
                                scope.launch { rm.connect() }
                            }
                        }
                    }

                    updateIdleLobbyStatus()

                    delay(interval)

                } catch (e: AuthException) {
                    Log.e(TAG, "Auth failure — token revoked")
                    _authFailure.emit(Unit)
                    secureStorage.clearAll()
                    break  // stop heartbeating with revoked token
                } catch (e: Exception) {
                    Log.w(TAG, "Heartbeat failed: ${e.message}")
                    _lastHeartbeatError.value = e.message
                    // Exponential backoff capped at 30s
                    delay(backoffMs)
                    backoffMs = min(backoffMs * 2, Constants.HEARTBEAT_BACKOFF_MAX_MS)
                }
            }
        }
    }

    private suspend fun sendHeartbeat(): HeartbeatResponse? {
        val api = apiService
        val ss = secureStorage
        val pm = playbackManager

        val deviceToken = ss.getDeviceToken() ?: return null

        val battery = PoeticsApp.instance.batteryInfoProvider.getBatteryInfo()
        val state = pm.playbackState.value
        val subtitleTracks = when {
            !pm.currentVideoFileName.value.isNullOrBlank() -> pm.reportableSubtitleTracks(pm.currentVideoFileName.value)
            _lastKiosk.value?.enabled == true && !_lastKiosk.value?.videoFileName.isNullOrBlank() -> {
                pm.reportableSubtitleTracks(_lastKiosk.value?.videoFileName)
            }
            else -> pm.reportableSubtitleTracks()
        }

        val isActive = state == PlaybackState.PLAYING
                || state == PlaybackState.PAUSED
                || state == PlaybackState.LOADING

        val request = HeartbeatRequest(
            batteryPercent = battery.percent,
            isCharging = battery.isCharging,
            temperatureCelsius = battery.temperatureCelsius,
            playbackState = state.wireValue,
            playbackPositionSeconds = if (isActive) pm.positionSeconds.value else null,
            playbackDurationSeconds = if (isActive) pm.durationSeconds.value else null,
            currentAppId = Constants.APP_ID,
            currentExperienceId = if (isActive) pm.currentExperienceId.value else null,
            subtitleTracks = subtitleTracks,
        )

        return api.sendHeartbeat(deviceToken, request)
    }

    private fun pushIdleLobbyStatus() {
        scope.launch {
            updateIdleLobbyStatus()
        }
    }

    private suspend fun updateIdleLobbyStatus() {
        val ss = secureStorage
        val podId = ss.getPodId()
        val connectionStatus = when (realtimeManager.connectionState.value) {
            ConnectionState.CONNECTED -> "Live connected"
            ConnectionState.CONNECTING -> "Connecting"
            ConnectionState.DISCONNECTED, ConnectionState.UNAVAILABLE -> "Polling mode"
        }
        val kioskExperienceName = _lastKiosk.value
            ?.takeIf { it.enabled }
            ?.experienceName

        IdleLobbyBridge.writeStatus(
            applicationContext,
            IdleLobbyBridge.LobbyStatus(
                podId = podId,
                connectionStatus = connectionStatus,
                kioskExperienceName = kioskExperienceName,
            ),
        )
    }

    // ── Immediate heartbeat on state change ──────────────────

    /**
     * Send an out-of-cycle heartbeat immediately when playback state changes.
     * This prevents dashboard timelines from waiting for the next poll interval.
     */
    private fun startImmediateHeartbeatOnStateChange() {
        immediateHeartbeatJob?.cancel()
        immediateHeartbeatJob = playbackManager.playbackState
            .filter {
                it == PlaybackState.LOADING ||
                        it == PlaybackState.PLAYING ||
                        it == PlaybackState.PAUSED ||
                        it == PlaybackState.FINISHED ||
                        it == PlaybackState.IDLE ||
                        it == PlaybackState.ERROR
            }
            .onEach {
                Log.i(TAG, "Playback → ${it.wireValue} — sending immediate heartbeat")
                try {
                    withContext(Dispatchers.Main) {
                        playbackManager.updatePosition()
                    }
                    sendHeartbeat()
                } catch (e: Exception) {
                    Log.w(TAG, "Immediate heartbeat failed: ${e.message}")
                }
            }
            .launchIn(scope)
    }

    private fun startImmediateHeartbeatOnConnectionChange() {
        connectionHeartbeatJob?.cancel()
        connectionHeartbeatJob = realtimeManager.connectionState
            .onEach { state ->
                Log.i(TAG, "Connection → ${state.name.lowercase()} — sending immediate heartbeat")
                updateIdleLobbyStatus()
                try {
                    withContext(Dispatchers.Main) {
                        playbackManager.updatePosition()
                    }
                    sendHeartbeat()
                } catch (e: Exception) {
                    Log.w(TAG, "Immediate connection heartbeat failed: ${e.message}")
                }
            }
            .launchIn(scope)
    }

    // ── Kiosk auto-play ─────────────────────────────────────

    private fun handleKioskWake(kiosk: KioskConfig): Boolean {
        if (!kiosk.enabled) return false
        val pm = playbackManager

        val videoFileName = kiosk.videoFileName ?: return false
        val experienceId = kiosk.experienceId ?: return false

        // Force-stop any residual playback (safety net — screen-off handler
        // already calls stop(), but guard against edge cases).
        if (pm.playbackState.value != PlaybackState.IDLE) {
            Log.i(TAG, "Kiosk wake: stopping residual playback before relaunch")
            pm.stop()
        }

        Log.i(TAG, "Kiosk auto-play: $videoFileName (wake trigger, seeking to 0)")
        val started = pm.play(
            videoFileName = videoFileName,
            experienceId = experienceId,
            subtitlePreferences = kiosk.subtitles ?: SubtitlePreferences(),
            introVideoFileNames = kiosk.introVideoFileNames,
        )
        if (started) {
            lastKioskExperienceId = experienceId
        }
        return started
    }

    private fun isDeviceInteractive(): Boolean {
        val powerManager = getSystemService(POWER_SERVICE) as? PowerManager
        if (powerManager?.isInteractive == true) return true

        // On Quest, PowerManager.isInteractive is always false during VR
        // sessions because the 2D display is off. Check if a VR activity
        // process (:lobby or :vr) is running — if so, the user is wearing
        // the headset and we should treat the device as interactive.
        val am = getSystemService(Context.ACTIVITY_SERVICE) as? android.app.ActivityManager
        val vrProcessRunning = am?.runningAppProcesses?.any { proc ->
            proc.processName == "${packageName}:lobby" || proc.processName == "${packageName}:vr"
        } == true
        if (vrProcessRunning) return true

        return screenOn
    }

    private fun commandsForThisHeartbeat(
        commands: List<Command>,
        kioskWasPrioritized: Boolean,
    ): List<Command> {
        if (!kioskWasPrioritized) return commands
        return commands.filterNot { command -> shouldSuppressCommandForKioskWake(command.command) }
    }

    private fun suppressedCommandsForKioskWake(
        commands: List<Command>,
        kioskWasPrioritized: Boolean,
    ): List<Command> {
        if (!kioskWasPrioritized) return emptyList()
        return commands.filter { command -> shouldSuppressCommandForKioskWake(command.command) }
    }
    // ── Notification ────────────────────────────────────────

    private fun createNotificationChannel() {
        val channel = NotificationChannel(
            CHANNEL_ID,
            "Poetics Heartbeat",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Keeps the Poetics player connected to the operator dashboard"
            setShowBadge(false)
        }
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(channel)
    }

    private fun buildNotification(): Notification {
        return Notification.Builder(this, CHANNEL_ID)
            .setContentTitle("Poetics Player")
            .setContentText("Connected to operator dashboard")
            .setSmallIcon(R.drawable.ic_poetics_logo)
            .setOngoing(true)
            .build()
    }
}
