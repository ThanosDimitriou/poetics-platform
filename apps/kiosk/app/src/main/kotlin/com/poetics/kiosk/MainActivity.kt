package com.poetics.kiosk

import android.Manifest
import android.content.Intent
import android.media.AudioManager
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
import android.util.Log
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.poetics.kiosk.data.PlaybackAnalyticsStore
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
 *   - Request storage permissions on first launch (MANAGE_EXTERNAL_STORAGE on API 30+).
 *   - Auto-play the armed kiosk video on launch (if kiosk is armed via BootReceiver).
 *   - Show fullscreen video playback with ExoPlayer.
 *   - Admin surface (PIN-gated) for video selection and kiosk control.
 *   - Back press disarms kiosk and quits.
 *   - Manages lock-task entry/exit (device-owner only).
 */
class MainActivity : ComponentActivity() {

    private lateinit var kioskManager: KioskManager
    private lateinit var playbackEngine: KioskPlaybackEngine
    private lateinit var analyticsStore: PlaybackAnalyticsStore

    // Permission launcher for READ_MEDIA_VIDEO (API 33+)
    private val mediaPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        Log.i(TAG, "READ_MEDIA_VIDEO granted=$granted")
        if (!granted) {
            // Fallback: try MANAGE_EXTERNAL_STORAGE if media permission denied
            requestManageExternalStorage()
        }
    }

    // Settings launcher for MANAGE_EXTERNAL_STORAGE
    private val manageStorageLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { _ ->
        Log.i(TAG, "MANAGE_EXTERNAL_STORAGE result — isGranted=${Environment.isExternalStorageManager()}")
    }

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

        val autoPlay = intent.getBooleanExtra(BootReceiver.EXTRA_AUTO_PLAY, false)

        setContent {
            KioskTheme {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = PoeticsColors.Background,
                ) {
                    PermissionGate(
                        onReady = {
                            KioskContent(
                                activity = this@MainActivity,
                                kioskManager = kioskManager,
                                playbackEngine = playbackEngine,
                                analyticsStore = analyticsStore,
                                autoPlay = autoPlay,
                                onFinish = { finishAndRemoveTask() },
                            )
                        },
                    )
                }
            }
        }
    }

    /** Re-check storage permission on resume (user may have returned from settings). */
    override fun onResume() {
        super.onResume()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            val granted = Environment.isExternalStorageManager()
            Log.i(TAG, "onResume — MANAGE_EXTERNAL_STORAGE=$granted")
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        playbackEngine.release()
    }

    /** Check and request storage permissions. Exposed for composables. */
    fun requestStoragePermissions() {
        if (Environment.isExternalStorageManager()) {
            Log.i(TAG, "MANAGE_EXTERNAL_STORAGE already granted")
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            // API 33+ — try granular media permission first
            mediaPermissionLauncher.launch(Manifest.permission.READ_MEDIA_VIDEO)
        } else {
            requestManageExternalStorage()
        }
    }

    private fun requestManageExternalStorage() {
        if (Environment.isExternalStorageManager()) return
        val intent = Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION).apply {
            data = android.net.Uri.parse("package:$packageName")
        }
        manageStorageLauncher.launch(intent)
    }

    companion object {
        private const val TAG = "MainActivity"
    }
}

/**
 * Composable that gates the app behind storage permission.
 */
@Composable
private fun PermissionGate(onReady: @Composable () -> Unit) {
    val context = LocalContext.current
    val activity = context as? MainActivity
    var hasStorageAccess by remember { mutableStateOf(Environment.isExternalStorageManager()) }
    var dismissed by remember { mutableStateOf(false) }

    // Re-check permission each time composable recomposes (e.g. returning from settings)
    LaunchedEffect(Unit) {
        hasStorageAccess = Environment.isExternalStorageManager()
    }

    LaunchedEffect(Unit) {
        if (!hasStorageAccess && !dismissed) {
            activity?.requestStoragePermissions()
        }
    }

    if (hasStorageAccess || dismissed) {
        onReady()
    } else {
        // Show permission prompt
        Box(
            modifier = Modifier.fillMaxSize(),
            contentAlignment = Alignment.Center,
        ) {
            Column(
                horizontalAlignment = Alignment.CenterHorizontally,
                modifier = Modifier.padding(32.dp),
            ) {
                Text(
                    text = "Storage Access Required",
                    style = MaterialTheme.typography.headlineSmall,
                    color = PoeticsColors.TextPrimary,
                    fontWeight = FontWeight.Bold,
                )
                Spacer(modifier = Modifier.height(12.dp))
                Text(
                    text = "Poetics Kiosk needs access to files in\n${Constants.VIDEO_DIR}\n\nto play videos.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = PoeticsColors.TextSecondary,
                    textAlign = TextAlign.Center,
                )
                Spacer(modifier = Modifier.height(24.dp))
                Button(
                    onClick = {
                        hasStorageAccess = Environment.isExternalStorageManager()
                        if (!hasStorageAccess) {
                            activity?.requestStoragePermissions()
                        }
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = PoeticsColors.Cobalt,
                        contentColor = PoeticsColors.Background,
                    ),
                ) {
                    Text("Grant Access")
                }
                Spacer(modifier = Modifier.height(8.dp))
                TextButton(
                    onClick = { dismissed = true },
                ) {
                    Text("Skip", color = PoeticsColors.TextTertiary)
                }
            }
        }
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
    // Also handles cleanup after spatial playback exit (disarms kiosk, resets engine).
    LaunchedEffect(autoPlay, resumeCount, kioskState.isArmed, kioskState.selectedVideo) {
        // Always clean up spatial state on any resume — the spatial activity
        // runs in :vr process and can't call justReturnedFromSpatial() directly.
        // DataStore writes from :vr process also don't propagate reliably, so
        // we disarm here in the main process.
        if (playbackEngine.isSpatialPlaying.value) {
            Log.i("KioskContent", "Cleaning up after spatial playback exit — disarming kiosk")
            playbackEngine.justReturnedFromSpatial()
            analyticsStore.refresh()
            scope.launch { kioskManager.disarm() }
            return@LaunchedEffect  // don't auto-play on the resume that cleans up spatial
        }

        if (kioskState.isArmed && !kioskState.selectedVideo.isNullOrBlank()) {
            // Skip if already playing/loading
            val currentState = playbackEngine.playbackState.value
            if (currentState == PlaybackState.PLAYING || currentState == PlaybackState.LOADING) return@LaunchedEffect

            // Skip initial composition without autoPlay flag (not from boot receiver)
            if (!autoPlay && resumeCount == 0) return@LaunchedEffect

            Log.i("KioskContent", "Auto-play triggered for video=${kioskState.selectedVideo} (autoPlay=$autoPlay resumeCount=$resumeCount)")
            val started = playbackEngine.play(
                videoFileName = kioskState.selectedVideo!!,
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

/** Set media volume to 70% (scaled to system max). */
private fun setVolume70(activity: ComponentActivity) {
    val audioManager = activity.getSystemService(AudioManager::class.java) ?: return
    val max = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
    val target = (max * 0.7f).toInt().coerceIn(0, max)
    audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
    Log.i("KioskContent", "Volume set to $target / $max (70%)")
}
