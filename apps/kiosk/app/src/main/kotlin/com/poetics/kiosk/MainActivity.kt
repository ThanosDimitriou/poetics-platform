package com.poetics.kiosk

import android.media.AudioManager
import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.poetics.kiosk.data.PlaybackAnalyticsStore
import com.poetics.kiosk.domain.KioskManager
import com.poetics.kiosk.playback.KioskPlaybackEngine
import com.poetics.kiosk.playback.PlaybackState
import com.poetics.kiosk.ui.screens.AdminScreen
import com.poetics.kiosk.ui.screens.KioskPlaybackScreen
import com.poetics.kiosk.ui.theme.PoeticsColors
import com.poetics.kiosk.ui.theme.PoeticsKioskTheme
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Main activity for Poetics Kiosk.
 *
 * Responsibilities:
 *   - Videos live in the app's own media folder (see VideoStorage); each fresh start opens
 *     the "All files access" screen until granted (AllFilesAccessPrompt) for the HMS/legacy folders.
 *   - Auto-play the armed kiosk video on launch (if kiosk is armed via BootReceiver).
 *   - Show fullscreen video playback with ExoPlayer.
 *   - Admin surface (PIN-gated) for video selection and kiosk control.
 *   - Back press disarms kiosk and quits.
 *   - Disarms after 360° playback only on a deliberate exit (EXTRA_ADMIN_EXIT from the volume combo);
 *     a failed or interrupted 360° start keeps the kiosk armed.
 *   - Manages lock-task entry/exit (device-owner only).
 */
class MainActivity : ComponentActivity() {

    private lateinit var kioskManager: KioskManager
    private lateinit var playbackEngine: KioskPlaybackEngine
    private lateinit var analyticsStore: PlaybackAnalyticsStore

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val app = application as KioskApp
        kioskManager = app.kioskManager
        playbackEngine = app.playbackEngine
        analyticsStore = app.analyticsStore

        // Keep screen on
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        // Back press → disarm + quit
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                Log.i(TAG, "Back pressed — disarming kiosk and quitting")
                kotlinx.coroutines.MainScope().launch {
                    kioskManager.disarm()
                    playbackEngine.stop()
                    kioskManager.exitLockTask(this@MainActivity)
                    finishAndRemoveTask()
                }
            }
        })

        consumeAdminExit(intent)
        val autoPlay = intent.getBooleanExtra(BootReceiver.EXTRA_AUTO_PLAY, false)

        AllFilesAccessPrompt.maybeAsk(this, isFreshStart = savedInstanceState == null, isBootAutoPlay = autoPlay)

        setContent {
            PoeticsKioskTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = PoeticsColors.Paper,
                ) {
                    KioskContent(
                        activity = this@MainActivity,
                        kioskManager = kioskManager,
                        playbackEngine = playbackEngine,
                        analyticsStore = analyticsStore,
                        autoPlay = autoPlay,
                        onFinish = { finishAndRemoveTask() },
                    )
                }
            }
        }
    }

    override fun onNewIntent(intent: android.content.Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        consumeAdminExit(intent)
    }

    /** The spatial activity asks for a disarm with [EXTRA_ADMIN_EXIT]; flag it for KioskContent. */
    private fun consumeAdminExit(intent: android.content.Intent?) {
        if (intent?.getBooleanExtra(EXTRA_ADMIN_EXIT, false) == true) {
            Log.i(TAG, "Admin exit requested from spatial playback")
            playbackEngine.adminExitPending = true
            intent.removeExtra(EXTRA_ADMIN_EXIT)
        }
        if (intent?.getBooleanExtra(EXTRA_RELAUNCH_PLAYER, false) == true) {
            Log.i(TAG, "Spatial player was recreated after its process died — relaunching it fresh")
            playbackEngine.relaunchPending = true
            intent.removeExtra(EXTRA_RELAUNCH_PLAYER)
        }
        if (intent?.getBooleanExtra(EXTRA_PLAYER_FAILED, false) == true) {
            Log.i(TAG, "Spatial player closed after a failure — waiting for the next wake to retry")
            playbackEngine.playerFailedPending = true
            intent.removeExtra(EXTRA_PLAYER_FAILED)
        }
    }

    override fun onResume() {
        super.onResume()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        Log.i(TAG, "onResume — video folder=${VideoStorage.videoDir().absolutePath}")
    }

    override fun onDestroy() {
        super.onDestroy()
        playbackEngine.release()
    }

    companion object {
        private const val TAG = "MainActivity"

        /** Sent by KioskSpatialPlaybackActivity when the volume combo is held: disarm the kiosk. */
        const val EXTRA_ADMIN_EXIT = "admin_exit"

        /** Sent by KioskSpatialPlaybackActivity when it was recreated after process death: start a fresh player. */
        const val EXTRA_RELAUNCH_PLAYER = "relaunch_player"

        /** Sent by KioskSpatialPlaybackActivity when it closed after a failure: don't replay at once. */
        const val EXTRA_PLAYER_FAILED = "player_failed"
    }
}

/**
 * Root composable — switches between admin screen and playback screen.
 */
@Composable
private fun KioskContent(
    activity: ComponentActivity,
    kioskManager: KioskManager,
    playbackEngine: KioskPlaybackEngine,
    analyticsStore: PlaybackAnalyticsStore,
    autoPlay: Boolean,
    onFinish: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val kioskState by kioskManager.state.collectAsState()
    val playbackState by playbackEngine.playbackState.collectAsState()

    var showAdmin by remember { mutableStateOf(false) }

    // Track resumes via lifecycle for HMD wake detection
    val lifecycle = androidx.lifecycle.compose.LocalLifecycleOwner.current.lifecycle
    var resumeCount by remember { mutableStateOf(0) }
    DisposableEffect(lifecycle) {
        val observer = androidx.lifecycle.LifecycleEventObserver { _, event ->
            if (event == androidx.lifecycle.Lifecycle.Event.ON_RESUME) {
                resumeCount++
            }
        }
        lifecycle.addObserver(observer)
        onDispose { lifecycle.removeObserver(observer) }
    }

    // Auto-play on boot (via EXTRA_AUTO_PLAY) or on HMD wake (via resume).
    // Also handles cleanup after spatial playback exit (resets engine; disarms only on admin exit).
    LaunchedEffect(autoPlay, resumeCount, kioskState.isArmed, kioskState.selectedVideo) {
        // Clean up after the spatial activity (it runs in the :vr process and can't call
        // justReturnedFromSpatial() directly). Disarm only on a deliberate exit (volume combo);
        // a failed or interrupted 360° start (e.g. a slow cold boot) keeps the kiosk armed so
        // the film plays again on the next wake or boot. DataStore writes from :vr don't
        // propagate reliably, so the disarm happens here in the main process.
        val adminExit = playbackEngine.adminExitPending
        var relaunch = playbackEngine.relaunchPending && !adminExit
        if (relaunch) playbackEngine.relaunchPending = false
        if (playbackEngine.isSpatialPlaying.value || adminExit) {
            val failed = playbackEngine.playerFailedPending
            playbackEngine.playerFailedPending = false
            // The player is gone without an admin exit or a failure: it released itself after
            // a long sleep, or was killed (low memory, crash). If the headset is awake, the
            // viewer is waiting for the film — play it now rather than on the next wake.
            // A player that died soon after launch is not restarted, so a crash cannot loop.
            if (!relaunch && !adminExit && !failed && isHeadsetAwake(activity) &&
                !playbackEngine.isSpatialPlayerAlive()
            ) {
                val ranMs = android.os.SystemClock.elapsedRealtime() - playbackEngine.spatialLaunchedAt
                if (ranMs >= MIN_RUN_BEFORE_REPLAY_MS) {
                    Log.i("KioskContent", "Spatial player is gone (ran ${ranMs / 1000}s) — starting the film again")
                    relaunch = true
                } else {
                    Log.w("KioskContent", "Spatial player died ${ranMs / 1000}s after launch — waiting for the next wake")
                }
            }
            playbackEngine.justReturnedFromSpatial()
            analyticsStore.refresh()
            if (adminExit) {
                playbackEngine.adminExitPending = false
                Log.i("KioskContent", "Spatial playback left via admin exit — disarming kiosk")
                scope.launch { kioskManager.disarm() }
            } else {
                Log.i("KioskContent", "Spatial playback closed without admin exit — kiosk stays armed")
            }
            // Don't auto-play on the resume that cleans up spatial — unless the player
            // handed back or went away (see above), where the viewer is waiting for the film.
            if (!relaunch) return@LaunchedEffect
        }

        if (kioskState.isArmed && !kioskState.selectedVideo.isNullOrBlank()) {
            // Skip if already playing/loading
            val currentState = playbackEngine.playbackState.value
            if (currentState == PlaybackState.PLAYING || currentState == PlaybackState.LOADING) return@LaunchedEffect

            // Skip initial composition without autoPlay flag (not from boot receiver)
            if (!autoPlay && resumeCount == 0) return@LaunchedEffect

            val videoFileName = kioskState.selectedVideo!!
            // Right after a cold boot, shared storage can take a while to become readable.
            // Wait for the film instead of failing at once.
            if (!waitForVideoFile(playbackEngine, videoFileName)) {
                Log.w("KioskContent", "Video $videoFileName still not readable after ${VIDEO_WAIT_MS}ms — trying anyway")
            }

            Log.i("KioskContent", "Auto-play triggered for video=$videoFileName (autoPlay=$autoPlay resumeCount=$resumeCount)")
            val started = playbackEngine.play(
                videoFileName = videoFileName,
                enableSubtitles = kioskState.subtitlesEnabled,
                enableIntro = kioskState.introEnabled,
            )
            if (started) {
                setVolume70(activity)
                kioskManager.enterLockTask(activity)
            }
        }
    }

    // Position updates while playing
    LaunchedEffect(playbackState) {
        if (playbackState == PlaybackState.PLAYING) {
            while (true) {
                playbackEngine.updatePosition()
                delay(1_000)
            }
        }
    }

    // Handle playback finished → exit lock task
    LaunchedEffect(playbackState) {
        if (playbackState == PlaybackState.FINISHED) {
            delay(2_000)
            kioskManager.exitLockTask(activity)
        }
    }

    // Handle error → exit lock task
    LaunchedEffect(playbackState) {
        if (playbackState == PlaybackState.ERROR) {
            kioskManager.exitLockTask(activity)
        }
    }

    if (showAdmin) {
        AdminScreen(
            kioskManager = kioskManager,
            playbackEngine = playbackEngine,
            analyticsStore = analyticsStore,
            onDismiss = { showAdmin = false },
        )
    } else {
        KioskPlaybackScreen(
            playbackEngine = playbackEngine,
            kioskState = kioskState,
            playbackState = playbackState,
            onOpenAdmin = { showAdmin = true },
            onQuit = {
                scope.launch {
                    kioskManager.disarm()
                    playbackEngine.stop()
                    kioskManager.exitLockTask(activity)
                    onFinish()
                }
            },
        )
    }
}

/** A spatial player that dies sooner than this after launch is not restarted at once. */
private const val MIN_RUN_BEFORE_REPLAY_MS = 30_000L

private fun isHeadsetAwake(activity: ComponentActivity): Boolean =
    activity.getSystemService(android.os.PowerManager::class.java)?.isInteractive == true

private const val VIDEO_WAIT_MS = 60_000L
private const val VIDEO_WAIT_STEP_MS = 2_000L

/** Polls until [videoFileName] is readable, up to [VIDEO_WAIT_MS]. Returns false on timeout. */
private suspend fun waitForVideoFile(engine: KioskPlaybackEngine, videoFileName: String): Boolean {
    var waited = 0L
    while (true) {
        val found = withContext(Dispatchers.IO) { engine.hasVideoFile(videoFileName) }
        if (found) return true
        if (waited >= VIDEO_WAIT_MS) return false
        if (waited == 0L) Log.i("KioskContent", "Waiting for video $videoFileName to become readable")
        delay(VIDEO_WAIT_STEP_MS)
        waited += VIDEO_WAIT_STEP_MS
    }
}

/** Set media volume to 70% (scaled to system max). */
private fun setVolume70(activity: ComponentActivity) {
    val audioManager = activity.getSystemService(AudioManager::class.java) ?: return
    val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    val target = (max * 0.7f).toInt().coerceIn(0, max)
    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
    Log.i("KioskContent", "Volume set to $target / $max (70%)")
}
