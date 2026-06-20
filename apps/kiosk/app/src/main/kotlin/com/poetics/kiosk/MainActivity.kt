package com.poetics.kiosk

import android.os.Bundle
import android.util.Log
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import com.poetics.kiosk.domain.KioskManager
import com.poetics.kiosk.playback.KioskPlaybackEngine
import com.poetics.kiosk.playback.PlaybackState
import com.poetics.kiosk.ui.screens.AdminScreen
import com.poetics.kiosk.ui.screens.KioskPlaybackScreen
import com.poetics.kiosk.ui.theme.PoeticsColors
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Main activity for Poetics Kiosk.
 *
 * Responsibilities:
 *   - Auto-play the armed kiosk video on launch (if kiosk is armed via BootReceiver).
 *   - Show fullscreen video playback with ExoPlayer.
 *   - Admin surface (PIN-gated) for video selection and kiosk control.
 *   - Back press disarms kiosk and quits.
 *   - Manages lock-task entry/exit (device-owner only).
 */
class MainActivity : ComponentActivity() {

    private lateinit var kioskManager: KioskManager
    private lateinit var playbackEngine: KioskPlaybackEngine

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val app = application as KioskApp
        kioskManager = app.kioskManager
        playbackEngine = app.playbackEngine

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

        val autoPlay = intent.getBooleanExtra(BootReceiver.EXTRA_AUTO_PLAY, false)

        setContent {
            KioskTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = PoeticsColors.Background,
                ) {
                    KioskContent(
                        activity = this@MainActivity,
                        kioskManager = kioskManager,
                        playbackEngine = playbackEngine,
                        autoPlay = autoPlay,
                        onFinish = { finishAndRemoveTask() },
                    )
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }

    override fun onDestroy() {
        super.onDestroy()
        playbackEngine.release()
    }

    companion object {
        private const val TAG = "MainActivity"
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
    autoPlay: Boolean,
    onFinish: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val kioskState by kioskManager.state.collectAsState()
    val playbackState by playbackEngine.playbackState.collectAsState()

    var showAdmin by remember { mutableStateOf(false) }

    // Auto-play on boot
    LaunchedEffect(autoPlay, kioskState.isArmed, kioskState.selectedVideo) {
        if (autoPlay && kioskState.isArmed && !kioskState.selectedVideo.isNullOrBlank()) {
            Log.i("KioskContent", "Auto-play triggered for video=${kioskState.selectedVideo}")
            val started = playbackEngine.play(
                videoFileName = kioskState.selectedVideo!!,
                enableSubtitles = kioskState.subtitlesEnabled,
            )
            if (started) {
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

/**
 * Minimal theme wrapper using Poetics design tokens.
 */
@Composable
private fun KioskTheme(content: @Composable () -> Unit) {
    androidx.compose.material3.MaterialTheme(
        colorScheme = androidx.compose.material3.darkColorScheme(
            background = PoeticsColors.Background,
            surface = PoeticsColors.Surface,
            primary = PoeticsColors.Cobalt,
            onBackground = PoeticsColors.TextPrimary,
            onSurface = PoeticsColors.TextPrimary,
            onPrimary = PoeticsColors.Background,
            error = PoeticsColors.Error,
        ),
        content = content,
    )
}
