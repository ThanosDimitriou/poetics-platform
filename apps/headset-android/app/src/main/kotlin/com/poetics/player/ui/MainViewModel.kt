package com.poetics.player.ui

import android.app.Application
import android.content.Intent
import android.os.Build
import android.provider.Settings
import android.util.Log
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.poetics.player.command.CommandExecutor
import com.poetics.player.data.SecureStorage
import com.poetics.player.network.ApiService
import com.poetics.player.network.AuthException
import com.poetics.player.network.PairException
import com.poetics.player.network.models.HeartbeatResponse
import com.poetics.player.network.models.KioskConfig
import com.poetics.player.network.models.PairRequest
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.playback.IdleLobbyBridge
import com.poetics.player.playback.PlaybackState
import com.poetics.player.realtime.ConnectionState
import com.poetics.player.realtime.RealtimeManager
import com.poetics.player.service.HeartbeatService
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch

/**
 * Main ViewModel — orchestrates pairing, playback, and UI state.
 */
class MainViewModel(application: Application) : AndroidViewModel(application) {

    // ── Dependencies ────────────────────────────────────────
    val secureStorage = SecureStorage.getInstance(application)
    val apiService = ApiService()
    val playbackManager = PlaybackManager(application)
    val commandExecutor = CommandExecutor(application, playbackManager, apiService)
    val realtimeManager = RealtimeManager(application, secureStorage, playbackManager)

    // ── Navigation state ────────────────────────────────────
    enum class Screen { PAIRING, IDLE, PLAYBACK }

    private val _currentScreen = MutableStateFlow(Screen.PAIRING)
    val currentScreen: StateFlow<Screen> = _currentScreen.asStateFlow()

    // ── Pairing state ───────────────────────────────────────
    private val _pairingError = MutableStateFlow<String?>(null)
    val pairingError: StateFlow<String?> = _pairingError.asStateFlow()

    private val _isPairing = MutableStateFlow(false)
    val isPairing: StateFlow<Boolean> = _isPairing.asStateFlow()

    // ── Device info ─────────────────────────────────────────
    private val _deviceId = MutableStateFlow<String?>(null)
    val deviceId: StateFlow<String?> = _deviceId.asStateFlow()

    private val _podId = MutableStateFlow<String?>(null)
    val podId: StateFlow<String?> = _podId.asStateFlow()

    private val _organizationId = MutableStateFlow<String?>(null)
    val organizationId: StateFlow<String?> = _organizationId.asStateFlow()

    // ── Playback (delegated to PlaybackManager) ─────────────
    val playbackState: StateFlow<PlaybackState> = playbackManager.playbackState
    val positionSeconds: StateFlow<Int> = playbackManager.positionSeconds
    val durationSeconds: StateFlow<Int> = playbackManager.durationSeconds
    val currentExperienceId: StateFlow<String?> = playbackManager.currentExperienceId

    // ── Realtime ────────────────────────────────────
    val realtimeState: StateFlow<ConnectionState> = realtimeManager.connectionState

    /** Epoch seconds at which the stored RT access token expires. Null = no session stored. */
    private val _rtSessionExpiresAt = MutableStateFlow<Long?>(null)
    val rtSessionExpiresAt: StateFlow<Long?> = _rtSessionExpiresAt.asStateFlow()

    /** Number of consecutive failed Realtime connect attempts (reset to 0 on success). */
    val rtConnectAttempts: StateFlow<Int> = realtimeManager.connectAttempts

    // ── Heartbeat ──────────────────────────────────────
    val lastHeartbeatResponse: StateFlow<HeartbeatResponse?> = HeartbeatService.lastHeartbeatResponse
    val lastKiosk: StateFlow<KioskConfig?> = HeartbeatService.lastKiosk
    val lastHeartbeatError: StateFlow<String?> = HeartbeatService.lastHeartbeatError

    // ── Admin panel visibility ──────────────────────────────
    private val _showAdminPanel = MutableStateFlow(false)
    val showAdminPanel: StateFlow<Boolean> = _showAdminPanel.asStateFlow()

    init {
        // Check if already paired on startup
        viewModelScope.launch {
            if (secureStorage.hasToken()) {
                _deviceId.value = secureStorage.getDeviceId()
                _podId.value = secureStorage.getPodId()
                _organizationId.value = secureStorage.getOrganizationId()
                _rtSessionExpiresAt.value = secureStorage.getRtExpiresAt()
                _currentScreen.value = Screen.IDLE

                // Restore Realtime connection on cold start (§2.1)
                realtimeManager.connect()
            }
        }

        // Watch for auth failures from heartbeat service
        viewModelScope.launch {
            HeartbeatService.authFailure.collect {
                Log.w(TAG, "Auth failure received — returning to pairing")
                handleUnpair()
            }
        }

        // Watch for Realtime auth failures (§2.1 / §7 — Option B: log + fall back)
        viewModelScope.launch {
            realtimeManager.realtimeAuthFailure.collect {
                Log.w(TAG, "Realtime auth failure — falling back to heartbeat-only mode. Re-pair to restore Realtime.")
                // Don't auto-unpair — heartbeat continues to work.
                // The idle screen already shows realtimeState as DISCONNECTED.
            }
        }

        // Watch playback state to switch screens
        viewModelScope.launch {
            playbackManager.playbackState.collect { state ->
                when (state) {
                    PlaybackState.LOADING, PlaybackState.PLAYING, PlaybackState.PAUSED -> {
                        _currentScreen.value = Screen.PLAYBACK
                    }
                    PlaybackState.FINISHED -> {
                        // Stay on playback screen for one tick, then HeartbeatService flips to idle
                    }
                    PlaybackState.IDLE -> {
                        if (secureStorage.hasToken()) {
                            _currentScreen.value = Screen.IDLE
                        }
                    }
                    PlaybackState.ERROR -> {
                        // Show error on current screen, don't navigate
                    }
                }
            }
        }
    }

    // ── Pairing ─────────────────────────────────────────────

    fun pair(pairCode: String) {
        val normalizedCode = pairCode.trim().uppercase(java.util.Locale.ROOT)
        if (!PairingCode.isValid(normalizedCode)) {
            _pairingError.value = "Enter the 8-character dashboard code (0–9, A–F)"
            return
        }
        if (_isPairing.value) return
        viewModelScope.launch {
            _isPairing.value = true
            _pairingError.value = null

            try {
                val previousRtAccessToken = secureStorage.getRtAccessToken()
                val serial = getDeviceSerial()
                Log.i(TAG, "pair() serial=$serial model=${getDeviceModel()}")

                val request = PairRequest(
                    pairCode = normalizedCode,
                    serial = serial,
                    model = getDeviceModel(),
                    firmwareVersion = Build.DISPLAY ?: "unknown",
                )

                val response = apiService.pairDevice(request)
                Log.i(TAG, "[PAIR] received new session for device ${response.deviceId} at ${System.currentTimeMillis()}")

                // Store pairing data securely
                secureStorage.storePairingData(
                    deviceToken = response.deviceToken,
                    deviceId = response.deviceId,
                    organizationId = response.organizationId,
                    podId = response.podId,
                )

                // Store Realtime session if available
                response.realtime?.let { rt ->
                    secureStorage.storeRealtimeSession(
                        accessToken  = rt.accessToken,
                        refreshToken = rt.refreshToken,
                        expiresAt    = rt.expiresAt,
                        topic        = rt.topic,
                    )
                    _rtSessionExpiresAt.value = rt.expiresAt
                    Log.i(
                        TAG,
                        "[PAIR] stored new session=${previousRtAccessToken != rt.accessToken} topic=${rt.topic} expiresAt=${rt.expiresAt}",
                    )
                }

                _deviceId.value = response.deviceId
                _podId.value = response.podId
                _organizationId.value = response.organizationId
                _currentScreen.value = Screen.IDLE

                // Connect Realtime if session is available
                if (response.realtime != null) {
                    realtimeManager.connect()
                }

                Log.i(TAG, "Paired successfully: device=${response.deviceId} pod=${response.podId}")

            } catch (e: PairException) {
                Log.w(TAG, "PairException code=${e.code} msg=${e.message}")
                _pairingError.value = when (e.code) {
                    400 -> "Invalid or already-used pair code"
                    404 -> "Pair code not found — check the code and try again"
                    410 -> "Pair code expired — generate a new one"
                    else -> e.message ?: "Pairing failed"
                }
            } catch (e: Exception) {
                Log.e(TAG, "Pair failed with exception", e)
                _pairingError.value = "Network error: ${e.message}"
            } finally {
                _isPairing.value = false
            }
        }
    }

    /**
     * Direct pairing session import (used for automated provisioning / zero human intervention).
     */
    fun importPairingSession(
        deviceId: String,
        deviceToken: String,
        organizationId: String,
        podId: String?,
        accessToken: String?,
        refreshToken: String?,
        expiresAt: Long?,
        topic: String?,
    ) {
        viewModelScope.launch {
            _isPairing.value = true
            _pairingError.value = null
            try {
                secureStorage.storePairingData(
                    deviceToken = deviceToken,
                    deviceId = deviceId,
                    organizationId = organizationId,
                    podId = podId,
                )
                if (accessToken != null && refreshToken != null) {
                    val resolvedTopic = topic ?: "pods:$organizationId"
                    secureStorage.storeRealtimeSession(
                        accessToken = accessToken,
                        refreshToken = refreshToken,
                        expiresAt = expiresAt ?: (System.currentTimeMillis() / 1000L + 3600L),
                        topic = resolvedTopic,
                    )
                    _rtSessionExpiresAt.value = expiresAt
                }
                _deviceId.value = deviceId
                _podId.value = podId
                _organizationId.value = organizationId
                _currentScreen.value = Screen.IDLE

                realtimeManager.connect()
                Log.i(TAG, "importPairingSession() — connected device=$deviceId pod=$podId topic=$topic")
            } catch (e: Exception) {
                Log.e(TAG, "importPairingSession failed", e)
                _pairingError.value = e.message
            } finally {
                _isPairing.value = false
            }
        }
    }

    // ── Unpair ──────────────────────────────────────────────

    fun handleUnpair() {
        viewModelScope.launch {
            // Remove pairing before stopping playback, otherwise the IDLE emission
            // can launch another lobby while credentials are still present.
            secureStorage.clearAll()

            _deviceId.value = null
            _podId.value = null
            _organizationId.value = null
            _currentScreen.value = Screen.PAIRING
            _showAdminPanel.value = false
            playbackManager.stop()
            realtimeManager.disconnect()

            val app = getApplication<Application>()
            IdleLobbyBridge.requestClose(app)
            IdleLobbyBridge.terminateLobbyProcessIfRunning(app)
            SpatialLobbyState.markFinished()
            app.stopService(Intent(app, HeartbeatService::class.java))
            HeartbeatService.bringMainActivityToFront(app)
        }
    }

    // ── Admin panel ─────────────────────────────────────────

    fun showAdmin() { _showAdminPanel.value = true }
    fun hideAdmin() { _showAdminPanel.value = false }

    fun adminStop() {
        playbackManager.stop()
    }

    /**
     * Debug-only: trigger playback of a video file directly, bypassing pairing.
     * Used for testing via: adb shell am start -n com.poetics.player/.ui.MainActivity --es test_video "test_360.mp4"
     */
    fun debugTestPlay(videoFileName: String, introVideoFileNames: List<String> = emptyList()) {
        Log.i(TAG, "debugTestPlay() videoFileName=$videoFileName introVideoFileNames=$introVideoFileNames")
        val started = playbackManager.play(
            videoFileName,
            "debug-test",
            SubtitlePreferences(enabled = true, language = "auto"),
            introVideoFileNames = introVideoFileNames,
        )
        if (started) {
            _currentScreen.value = Screen.PLAYBACK
        }
    }

    // ── Helpers ──────────────────────────────────────────────

    /**
     * Get a stable device serial for the pairing request.
     *
     * Build.getSerial() requires READ_PRIVILEGED_PHONE_STATE on API 29+,
     * which we don't have (and can't get on Quest). We try ro.serialno
     * system property first (returns the ADB serial), falling back to
     * Settings.Secure.ANDROID_ID.
     */
    private fun getDeviceSerial(): String {
        // 1. Try system property (works on Quest without permissions)
        try {
            val propSerial = System.getProperty("ro.serialno")
            if (!propSerial.isNullOrBlank() && propSerial != "unknown") {
                return propSerial
            }
        } catch (_: Exception) {}

        // 2. Build.SERIAL (returns "unknown" on API 29+ but worth checking)
        try {
            @Suppress("DEPRECATION")
            val buildSerial = Build.SERIAL
            if (!buildSerial.isNullOrBlank() && buildSerial != "unknown") {
                return buildSerial
            }
        } catch (_: Exception) {}

        // 3. Android ID (always available, per-app-signing on API 26+)
        val androidId = Settings.Secure.getString(
            getApplication<Application>().contentResolver,
            Settings.Secure.ANDROID_ID,
        )
        if (!androidId.isNullOrBlank()) return androidId

        return "UNKNOWN"
    }

    private fun getDeviceModel(): String {
        val model = Build.MODEL?.lowercase() ?: "unknown"
        return when {
            "quest 3s" in model -> "quest_3s"
            "quest 3" in model  -> "quest_3"
            "quest 2" in model  -> "quest_2"
            "quest pro" in model -> "quest_pro"
            else -> model.replace(" ", "_")
        }
    }

    /**
     * Explicit teardown for hosts that are not a ViewModelStoreOwner. UnifiedActivity extends
     * the Spatial SDK's AppSystemActivity (a plain android.app.Activity, not ComponentActivity),
     * so no ViewModelStore ever calls [onCleared]; the activity calls this from onDestroy instead.
     */
    fun closeForHostDestroy() {
        onCleared()
    }

    override fun onCleared() {
        super.onCleared()
        // viewModelScope is only cancelled automatically by a ViewModelStore; cancel it here too
        // so collectors started in init() stop when a plain-Activity host destroys us.
        viewModelScope.cancel()
        if (_deviceId.value != null) {
            Log.i(TAG, "onCleared() while paired — preserving service-owned managers")
            return
        }
        apiService.close()
        realtimeManager.destroy()
        playbackManager.release()
    }

    companion object {
        private const val TAG = "MainViewModel"
    }
}
