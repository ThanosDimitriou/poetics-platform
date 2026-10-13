package com.poetics.player.ui

import android.content.Intent
import android.graphics.drawable.ColorDrawable
import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.viewmodel.compose.viewModel
import com.poetics.player.kiosk.KioskManager
import com.poetics.player.playback.IdleLobbyBridge
import com.poetics.player.playback.PlaybackState
import com.poetics.player.playback.VideoType
import com.poetics.player.realtime.ConnectionState
import com.poetics.player.service.HeartbeatService
import com.poetics.player.Constants
import com.poetics.player.BuildConfig
import com.poetics.player.ui.screens.AdminPanel
import com.poetics.player.ui.screens.IdleScreen
import com.poetics.player.ui.screens.PairingScreen
import com.poetics.player.ui.screens.PlaybackScreen
import com.poetics.player.ui.theme.PoeticsTheme
import java.io.File
import org.json.JSONObject

/**
 * Single activity for the Poetics VR Player.
 * Fullscreen, landscape, single-task, immersive mode.
 */
class MainActivity : ComponentActivity() {

    companion object {
        private const val TAG = "MainActivity"
    }

    private lateinit var kioskManager: KioskManager
    private var debugVideoLaunchPending = false

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        debugVideoLaunchPending = BuildConfig.ALLOW_ADB_PROVISIONING && intent?.hasExtra("test_video") == true
        enableEdgeToEdge()
        hideSystemUI()
        keepScreenOn()

        kioskManager = KioskManager(this)

        setContent {
            PoeticsTheme {
                val vm: MainViewModel = viewModel()
                val screen by vm.currentScreen.collectAsState()
                val showAdmin by vm.showAdminPanel.collectAsState()
                val playbackState by vm.playbackState.collectAsState()
                val videoType by vm.playbackManager.videoType.collectAsState()
                val deviceId by vm.deviceId.collectAsState()
                val podId by vm.podId.collectAsState()
                val kioskConfig by vm.lastKiosk.collectAsState()
                val realtimeState by vm.realtimeState.collectAsState()
                val isPaired = deviceId != null
                val hideIdleSurface = shouldHideIdleScreen(isPaired, showAdmin, playbackState, videoType)

                SideEffect {
                    updateIdleSurfaceVisibility(hideIdleSurface)
                }

                // Wire up HeartbeatService dependencies
                HeartbeatService.playbackManager = vm.playbackManager
                HeartbeatService.apiService = vm.apiService
                HeartbeatService.commandExecutor = vm.commandExecutor
                HeartbeatService.secureStorage = vm.secureStorage
                HeartbeatService.realtimeManager = vm.realtimeManager

                // Start heartbeat service once paired
                LaunchedEffect(isPaired) {
                    if (isPaired) startHeartbeatService()
                }

                // Lock task during playback (kiosk lockdown §3.6)
                when (playbackState) {
                    PlaybackState.PLAYING, PlaybackState.LOADING -> {
                        kioskManager.enterLockTask(this)
                    }
                    PlaybackState.IDLE, PlaybackState.FINISHED -> {
                        kioskManager.exitLockTask(this)
                    }
                    else -> {}
                }

                // Screen routing
                when (screen) {
                    MainViewModel.Screen.PAIRING -> {
                        PairingScreen(
                            onPair = { code -> vm.pair(code) },
                            isPairing = vm.isPairing.collectAsState().value,
                            error = vm.pairingError.collectAsState().value,
                        )
                    }
                    MainViewModel.Screen.IDLE -> {
                        if (!hideIdleSurface) {
                            IdleScreen(
                                podId = podId,
                                kioskConfig = kioskConfig,
                                realtimeState = realtimeState,
                                onLongPressAdmin = { vm.showAdmin() },
                            )
                        }
                    }
                    MainViewModel.Screen.PLAYBACK -> {
                        PlaybackScreen(
                            player = vm.playbackManager.getPlayer(),
                            videoType = videoType,
                        )
                    }
                }

                // Admin panel overlay
                if (showAdmin) {
                    AdminPanel(
                        viewModel = vm,
                        kioskManager = kioskManager,
                        onDismiss = { vm.hideAdmin() },
                    )
                }

                // Debug: handle test_video intent extras
                // Usage: adb shell am start -n com.poetics.player/.ui.MainActivity --es test_video "test_360.mp4" --esa test_intro_videos "intro_360.mp4"
                LaunchedEffect(Unit) {
                    processIncomingIntent(intent, vm)
                }

                LaunchedEffect(screen, showAdmin, playbackState, podId, realtimeState, kioskConfig) {
                    if (screen == MainViewModel.Screen.IDLE) {
                        IdleLobbyBridge.writeStatus(
                            this@MainActivity,
                            IdleLobbyBridge.LobbyStatus(
                                podId = podId,
                                connectionStatus = connectionStatusText(realtimeState),
                                kioskExperienceName = kioskConfig?.takeIf { it.enabled }?.experienceName,
                            ),
                        )
                        launchIdleLobbyIfNeeded(
                            isPaired = isPaired,
                            podId = podId,
                            connectionStatus = connectionStatusText(realtimeState),
                            kioskExperienceName = kioskConfig?.takeIf { it.enabled }?.experienceName,
                            adminVisible = showAdmin,
                            playbackState = playbackState,
                        )
                    }
                }
            }
        }
    }

    private fun launchIdleLobbyIfNeeded(
        isPaired: Boolean,
        podId: String?,
        connectionStatus: String,
        kioskExperienceName: String?,
        adminVisible: Boolean,
        playbackState: PlaybackState,
    ) {
        if (BuildConfig.ALLOW_ADB_PROVISIONING && (debugVideoLaunchPending || intent?.hasExtra("test_video") == true)) {
            Log.i(TAG, "Suppressing idle lobby launch: debug video launch pending")
            return
        }
        val launchBlockReason = SpatialLobbyState.launchBlockReason(
            isPaired = isPaired,
            adminVisible = adminVisible,
            playbackState = playbackState,
        )
        if (launchBlockReason != null) {
            Log.i(TAG, "Suppressing idle lobby launch: $launchBlockReason")
            return
        }
        if (IdleLobbyBridge.isLobbyProcessRunning(this)) {
            Log.i(TAG, "Suppressing idle lobby launch: lobby process already running")
            SpatialLobbyState.markFinished()
            return
        }

        Log.i(TAG, "Launching spatial idle lobby")
        SpatialLobbyState.markLaunchStarted()
        IdleLobbyBridge.clearCloseRequest(this)
        runCatching {
            startActivity(
                Intent(this, LobbyActivity::class.java).apply {
                    putExtra(LobbyActivity.EXTRA_POD_ID, podId)
                    putExtra(LobbyActivity.EXTRA_CONNECTION_STATUS, connectionStatus)
                    putExtra(LobbyActivity.EXTRA_KIOSK_EXPERIENCE_NAME, kioskExperienceName)
                }
            )
        }.onFailure { error ->
            Log.e(TAG, "Failed to launch spatial idle lobby; staying on 2D idle fallback", error)
            SpatialLobbyState.markFailed()
        }
    }

    private fun connectionStatusText(realtimeState: ConnectionState): String {
        return when (realtimeState) {
            ConnectionState.CONNECTED -> "Live connected"
            ConnectionState.CONNECTING -> "Connecting"
            ConnectionState.DISCONNECTED, ConnectionState.UNAVAILABLE -> "Polling mode"
        }
    }

    private fun shouldHideIdleScreen(
        isPaired: Boolean,
        adminVisible: Boolean,
        playbackState: PlaybackState,
        videoType: VideoType,
    ): Boolean {
        if (adminVisible) return false
        if (videoType.usesImmersiveActivity && (playbackState == PlaybackState.PLAYING || playbackState == PlaybackState.LOADING || playbackState == PlaybackState.PAUSED)) {
            return true
        }
        if (!SpatialLobbyState.spatialLobbyEnabled || !isPaired || playbackState != PlaybackState.IDLE) {
            return false
        }

        return SpatialLobbyState.idleLobbyLaunchInProgress || IdleLobbyBridge.isLobbyProcessRunning(this)
    }

    private fun hideSystemUI() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        val controller = WindowInsetsControllerCompat(window, window.decorView)
        controller.hide(WindowInsetsCompat.Type.systemBars())
        controller.systemBarsBehavior =
            WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
    }

    private fun keepScreenOn() {
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    private fun updateIdleSurfaceVisibility(hideSurface: Boolean) {
        window.setBackgroundDrawable(
            ColorDrawable(
                if (hideSurface) android.graphics.Color.TRANSPARENT else android.graphics.Color.parseColor("#09090C")
            )
        )
        window.decorView.alpha = if (hideSurface) 0f else 1f
    }

    private fun startHeartbeatService() {
        val intent = Intent(this, HeartbeatService::class.java)
        startForegroundService(intent)
    }

    override fun onResume() {
        super.onResume()
        if (SpatialLobbyState.idleLobbyLaunchInProgress && !IdleLobbyBridge.isLobbyProcessRunning(this)) {
            SpatialLobbyState.markFinished()
        }
        hideSystemUI()
        // Signal HeartbeatService that we're awake — arms kiosk auto-play
        HeartbeatService.onAppResume()
    }

    override fun onPause() {
        super.onPause()
        // Only signal sleep if we're NOT transitioning to ImmersivePlaybackActivity.
        // On Quest, launching the VR activity causes MainActivity.onPause() to fire —
        // we must not treat that as a headset sleep and kill playback.
        val vm = try {
            androidx.lifecycle.ViewModelProvider(this)[MainViewModel::class.java]
        } catch (_: Exception) { null }
        val isIdleLobbyTransition = SpatialLobbyState.idleLobbyLaunchInProgress || IdleLobbyBridge.isLobbyProcessRunning(this)
        if (
            vm?.playbackManager?.isLaunchingImmersive != true &&
            !HeartbeatService.immersiveLaunchInProgress &&
            !isIdleLobbyTransition
        ) {
            HeartbeatService.onAppPause()
        } else if (isIdleLobbyTransition) {
            Log.i(TAG, "Ignoring MainActivity pause during idle lobby transition")
        }
    }

    override fun onStop() {
        super.onStop()
        if (!isFinishing && IdleLobbyBridge.isLobbyProcessRunning(this)) {
            Log.i(TAG, "Keeping MainActivity alive while spatial lobby owns idle")
        }
    }

    override fun onNewIntent(newIntent: Intent) {
        super.onNewIntent(newIntent)
        intent = newIntent
        val vm = try {
            androidx.lifecycle.ViewModelProvider(this)[MainViewModel::class.java]
        } catch (_: Exception) { null }
        if (vm != null) {
            processIncomingIntent(newIntent, vm)
        }
    }

    private fun processIncomingIntent(targetIntent: Intent?, vm: MainViewModel) {
        if (targetIntent == null || !BuildConfig.ALLOW_ADB_PROVISIONING) return

        // 1. Session file
        val sessionFile = File(Constants.VIDEO_DIR, "session.json")
        if (!BuildConfig.LOCAL_SMOKE && sessionFile.exists()) {
            try {
                val json = JSONObject(sessionFile.readText())
                val devToken = json.optString("device_token")
                val devId = json.optString("device_id")
                val orgId = json.optString("organization_id")
                val pId = json.optString("pod_id").takeIf { it.isNotBlank() && it != "null" }
                val rt = json.optJSONObject("realtime")
                val accTok = rt?.optString("access_token")
                val refTok = rt?.optString("refresh_token")
                val expAt = if (rt != null && rt.has("expires_at")) rt.optLong("expires_at") else null
                val top = rt?.optString("topic") ?: "pods:$orgId"
                if (devToken.isNotBlank() && devId.isNotBlank() && orgId.isNotBlank()) {
                    vm.importPairingSession(
                        deviceId = devId,
                        deviceToken = devToken,
                        organizationId = orgId,
                        podId = pId,
                        accessToken = accTok,
                        refreshToken = refTok,
                        expiresAt = expAt,
                        topic = top,
                    )
                    sessionFile.delete()
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to import session from session.json", e)
            }
        }

        // 2. session_json intent extra
        targetIntent.getStringExtra("session_json")?.let { rawJson ->
            try {
                val json = JSONObject(rawJson)
                val devToken = json.optString("device_token")
                val devId = json.optString("device_id")
                val orgId = json.optString("organization_id")
                val pId = json.optString("pod_id").takeIf { it.isNotBlank() && it != "null" }
                val rt = json.optJSONObject("realtime")
                val accTok = rt?.optString("access_token")
                val refTok = rt?.optString("refresh_token")
                val expAt = if (rt != null && rt.has("expires_at")) rt.optLong("expires_at") else null
                val top = rt?.optString("topic") ?: "pods:$orgId"
                if (devToken.isNotBlank() && devId.isNotBlank() && orgId.isNotBlank()) {
                    vm.importPairingSession(
                        deviceId = devId,
                        deviceToken = devToken,
                        organizationId = orgId,
                        podId = pId,
                        accessToken = accTok,
                        refreshToken = refTok,
                        expiresAt = expAt,
                        topic = top,
                    )
                }
            } catch (e: Exception) {
                Log.e(TAG, "Failed to import session from intent extra", e)
            }
            targetIntent.removeExtra("session_json")
        }

        // 3. pair_code intent extra
        targetIntent.getStringExtra("pair_code")?.let { pairCode ->
            vm.pair(pairCode)
            targetIntent.removeExtra("pair_code")
        }

        // 4. command extra (launch, stop, pause, resume)
        targetIntent.getStringExtra("command")?.let { cmd ->
            Log.i(TAG, "processIncomingIntent command=$cmd")
            when (cmd.lowercase()) {
                "launch" -> {
                    val video = targetIntent.getStringExtra("video") ?: targetIntent.getStringExtra("test_video") ?: "Genesis.mp4"
                    val intros = targetIntent.getStringArrayExtra("test_intro_videos")?.toList().orEmpty()
                    vm.debugTestPlay(video, intros)
                    debugVideoLaunchPending = false
                }
                "stop" -> vm.playbackManager.stop()
                "pause" -> vm.playbackManager.pause()
                "resume" -> vm.playbackManager.resume()
                "set_volume" -> {
                    val rawLevel = targetIntent.getStringExtra("level")?.toFloatOrNull()
                        ?: if (targetIntent.hasExtra("level")) targetIntent.getFloatExtra("level", 0.5f) else 0.5f
                    vm.playbackManager.setVolume(rawLevel)
                }
                "reboot" -> {}
            }
            targetIntent.removeExtra("command")
            targetIntent.removeExtra("level")
            targetIntent.removeExtra("video")
        }

        // 5. test_video intent extra
        targetIntent.getStringExtra("test_video")?.let { fileName ->
            val introVideoFileNames = targetIntent.getStringArrayExtra("test_intro_videos")?.toList().orEmpty()
            vm.debugTestPlay(fileName, introVideoFileNames)
            targetIntent.removeExtra("test_video")
            targetIntent.removeExtra("test_intro_videos")
            debugVideoLaunchPending = false
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        // Don't stop the service — it's a foreground service that should survive activity death
    }
}
