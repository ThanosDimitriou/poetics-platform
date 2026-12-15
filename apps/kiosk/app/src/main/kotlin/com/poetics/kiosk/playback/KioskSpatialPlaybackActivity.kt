package com.poetics.kiosk.playback
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import androidx.core.content.ContextCompat
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.os.SystemClock
import android.util.Log
import android.view.Gravity
import android.view.KeyEvent
import android.view.Surface
import android.view.View
import android.widget.TextView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.text.Cue
import androidx.media3.exoplayer.ExoPlayer
import com.meta.spatial.core.Entity
import com.meta.spatial.core.Pose
import com.meta.spatial.core.SpatialFeature
import com.meta.spatial.core.Vector2
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.ReferenceSpace
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.*
import com.meta.spatial.vr.VRFeature
import com.poetics.kiosk.Constants
import com.poetics.kiosk.MainActivity
import com.poetics.kiosk.VideoStorage
import com.poetics.kiosk.data.PlaybackAnalyticsStore
import java.io.File
import kotlin.math.PI
import kotlin.math.tan

class KioskSpatialPlaybackActivity : AppSystemActivity() {

    private var exoPlayer: ExoPlayer? = null
    private lateinit var analyticsStore: PlaybackAnalyticsStore
    private var videoPanelEntity: Entity? = null
    private var stereoPanelEntity: Entity? = null
    private var subtitlePanelEntity: Entity? = null
    private var subtitleTextView: TextView? = null
    private var currentSurface: Surface? = null
    private var currentSubtitleText: String = ""
    private var isFinishing: Boolean = false
    private var pausedByLifecycle: Boolean = false

    // Volume button combo detection
    private var volDownHeldMs: Long = 0L
    private var volUpHeldMs: Long = 0L
    private val ADMIN_EXIT_HOLD_MS = 3_000L

    private val LIFECYCLE_PAUSE_GRACE_MS = 1_500L
    private val handler = Handler(Looper.getMainLooper())
    /** True between onResume and onPause. */
    private var isResumedNow: Boolean = false
    /** True once the player was paused because the headset went to sleep. */
    private var sleepPaused: Boolean = false
    /** elapsedRealtime() when the player was paused for sleep; 0 while awake. */
    private var sleepStartedAt: Long = 0L

    // A paused-but-alive player must not keep decoding while the headset sleeps:
    // with rendering off the 360 pipeline stays "playing" against a surface nobody
    // drains, and the :vr native heap grew by gigabytes over long sleeps.
    private val lifecyclePauseRunnable = Runnable {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (pm?.isInteractive == false) pauseForSleep("onPause + ${LIFECYCLE_PAUSE_GRACE_MS}ms")
    }

    /** Safety net: catches a sleep that does not come with an onPause of its own,
     *  and a wake that does not come with an onResume. */
    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                Intent.ACTION_SCREEN_OFF -> pauseForSleep("screen off")
                Intent.ACTION_SCREEN_ON -> if (isResumedNow && sleepPaused) {
                    Log.i(TAG, "Screen on while still resumed — restarting playback")
                    restartFromBeginning()
                }
            }
        }
    }

    private fun pauseForSleep(reason: String) {
        val p = exoPlayer ?: return
        if (isFinishing || sleepPaused) return
        Log.i(TAG, "Headset sleep — pausing playback ($reason)")
        p.pause()
        sleepPaused = true
        sleepStartedAt = SystemClock.elapsedRealtime()
        handler.removeCallbacks(sleepReleaseRunnable)
        handler.postDelayed(sleepReleaseRunnable, LONG_SLEEP_MS)
    }

    // While the headset sleeps the Spatial SDK grows this process by ~30 MB/min, and only
    // ending the process gives it back. After a long sleep, end the player; the kiosk starts
    // a fresh one on the next wake (MainActivity sees the player gone and plays the film).
    private val sleepReleaseRunnable = Runnable {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (isFinishing || !sleepPaused || pm?.isInteractive != false) return@Runnable
        val sleptMin = (SystemClock.elapsedRealtime() - sleepStartedAt) / 60_000
        Log.i(TAG, "Asleep for $sleptMin min — releasing the player; the next wake starts a fresh one")
        isFinishing = true
        exoPlayer?.release(); exoPlayer = null
        finish()
        android.os.Process.killProcess(android.os.Process.myPid())
    }

    /** After a long sleep the Spatial SDK keeps growing the native heap even once the film
     *  plays again (seen: +130 MB/min after a 45-minute sleep, until the low-memory killer
     *  ends the process). Only a fresh :vr process clears it, so start one on such a wake. */
    private fun freshPlayerReason(): String? {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (pm?.isInteractive == false) return null   // still asleep: SCREEN_ON decides later
        val sleptMs = if (sleepStartedAt > 0L) SystemClock.elapsedRealtime() - sleepStartedAt else 0L
        val heapMb = android.os.Debug.getNativeHeapAllocatedSize() / (1024 * 1024)
        return when {
            sleptMs > LONG_SLEEP_MS -> "slept ${sleptMs / 60_000} min"
            heapMb > FRESH_PLAYER_HEAP_MB -> "native heap ${heapMb} MB"
            else -> null
        }
    }

    private val VIDEO_PANEL_ID_MONO = 1001
    private val VIDEO_PANEL_ID_STEREO = 1002
    private val SUBTITLE_PANEL_ID = 2001
    private val SPHERE_RADIUS = 300.0f

    // ── Panel state ────────────────────────────────────────
    private var monoSurface: Surface? = null
    private var stereoScreen: Surface? = null
    private var activePanelId: Int = VIDEO_PANEL_ID_MONO

    // Subtitle constants (from VR player)
    private val SUBTITLE_DISTANCE_M = 5.8f
    private val SUBTITLE_VERTICAL_ANGLE_DEGREES = 10.0f
    private val SUBTITLE_PANEL_WIDTH_DEGREES = 34.0f
    private val SUBTITLE_PANEL_HEIGHT_DEGREES = 7.4f
    private val SUBTITLE_TEXT_SIZE_SP = 17.0f
    private val SUBTITLE_BACKGROUND_ALPHA = 90
    private val SUBTITLE_MAX_LINES = 3
    private lateinit var typeface: Typeface

    // ── Lifecycle ──────────────────────────────────────────

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        analyticsStore = PlaybackAnalyticsStore(applicationContext)
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        Log.i(TAG, "onCreate — instance=${this.hashCode()} taskId=${taskId}")
        // After its process dies (e.g. the low-memory killer), the system recreates this
        // activity from its old launch intent. That instance never gets VR focus: sound
        // plays but the viewer sees passthrough. Hand back to the kiosk for a clean launch.
        val launchedAt = intent.getLongExtra(EXTRA_LAUNCH_ELAPSED, 0L)
        val launchAgeMs = SystemClock.elapsedRealtime() - launchedAt
        if (savedInstanceState != null || (launchedAt > 0L && launchAgeMs > STALE_LAUNCH_MS)) {
            Log.w(TAG, "Recreated after the player process died (saved=${savedInstanceState != null} launchAge=${launchAgeMs}ms) — handing back for a clean start")
            handBackForCleanStart()
            return
        }
        val screenFilter = IntentFilter().apply {
            addAction(Intent.ACTION_SCREEN_OFF)
            addAction(Intent.ACTION_SCREEN_ON)
        }
        ContextCompat.registerReceiver(this, screenReceiver, screenFilter, ContextCompat.RECEIVER_NOT_EXPORTED)
        processIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        Log.i(TAG, "onNewIntent — replacing intent extras")
        setIntent(intent)
        processIntent(intent)
    }

    /** Folder chosen by the main process; resolved again here only if missing. */
    private fun videoDir(): File =
        intent.getStringExtra(EXTRA_VIDEO_DIR)?.let(::File) ?: VideoStorage.videoDir()

    private fun processIntent(intent: Intent) {
        val videoFileName = intent.getStringExtra(EXTRA_VIDEO_FILE_NAME)
        if (videoFileName == null) {
            Log.e(TAG, "No video file name provided"); finish(); return
        }
        if (!File(videoDir(), videoFileName).exists()) {
            Log.e(TAG, "Video file not found: $videoFileName"); finish(); return
        }
        Log.i(TAG, "processIntent — video=$videoFileName format=${mainFormatFromIntent()}")
    }

    override fun onPause() {
        super.onPause()
        isResumedNow = false
        pausedByLifecycle = true
        // Pause only if this pause is the headset going to sleep (screen off after
        // the grace period); other pauses (system dialogs, task reorder) keep playing.
        // Wake restarts from the intro anyway, so nothing primed is lost.
        handler.removeCallbacks(lifecyclePauseRunnable)
        handler.postDelayed(lifecyclePauseRunnable, LIFECYCLE_PAUSE_GRACE_MS)
    }

    override fun onResume() {
        super.onResume()
        isResumedNow = true
        handler.removeCallbacks(lifecyclePauseRunnable)
        if (!pausedByLifecycle || exoPlayer == null) return
        pausedByLifecycle = false
        restartFromBeginning()
        // A resume can arrive while the headset is still asleep (seen right after
        // sleep on Horizon OS). Re-check shortly: the runnable pauses only if the
        // screen is off, and SCREEN_ON then restarts playback on the real wake.
        handler.postDelayed(lifecyclePauseRunnable, LIFECYCLE_PAUSE_GRACE_MS)
    }

    /** Restart the experience from the intro (or the start of the main film). */
    private fun restartFromBeginning() {
        handler.removeCallbacks(sleepReleaseRunnable)
        // Fallback for a release that did not run (the timer can lag while the CPU sleeps).
        freshPlayerReason()?.let { reason ->
            Log.i(TAG, "Headset woke — starting a fresh player process ($reason)")
            handBackForCleanStart()
            return
        }
        sleepPaused = false
        sleepStartedAt = 0L
        val p = exoPlayer ?: return
        val introFileName = intent.getStringExtra(EXTRA_INTRO_VIDEO_FILE_NAME)
        val introFile = introFileName?.let { File(videoDir(), it).takeIf { f -> f.exists() } }

        if (introFile != null) {
            // On wake, restart the full experience from the intro.
            // We cannot just seekTo(0) because after the intro→main manual transition
            // the player holds the main video item, not the intro.
            Log.i(TAG, "Headset woke — restarting from intro")
            val introFmt = introFormat ?: VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.MONO)
            val targetPanel = panelIdFor(introFmt)
            introPlayed = false      // pendingMainItem is still set from onSurfaceReady
            countedCurrentRun = false
            p.stop()
            p.clearMediaItems()
            // Prepare the intro and seek to 0 BEFORE switching panels,
            // so the panel surface is only attached once the player is
            // already positioned at the start of the intro.
            p.setMediaItem(MediaItem.fromUri(android.net.Uri.fromFile(introFile)))
            p.prepare()
            p.seekTo(0L)
            activePanelId = targetPanel
            showPanel(targetPanel)
            val surface = if (targetPanel == VIDEO_PANEL_ID_MONO) monoSurface else stereoScreen
            surface?.let { currentSurface = it; p.setVideoSurface(it) }
            p.playWhenReady = true
        } else {
            // No intro configured — seek to start of main video
            Log.i(TAG, "Headset woke — seeking to start of main")
            countedCurrentRun = false
            currentSurface?.let { p.setVideoSurface(it) }
            p.seekTo(0L)
            if (!p.isPlaying) p.play()
        }
    }

    // ── Spatial SDK ────────────────────────────────────────

    override fun registerFeatures(): List<SpatialFeature> = listOf(VRFeature(this))

    override fun registerPanels(): List<PanelRegistration> = listOf(
        // MONO panel — used for MONO 360 content (e.g. intro, most Poetics videos)
        VideoSurfacePanelRegistration(
            VIDEO_PANEL_ID_MONO,
            surfaceConsumer = { _, s ->
                monoSurface = s
                if (exoPlayer != null && activePanelId == VIDEO_PANEL_ID_MONO) {
                    exoPlayer?.setVideoSurface(s)
                    currentSurface = s
                }
                onSurfaceReady()
            },
            settingsCreator = { _ -> panelSettingsFor(VideoStereoMode.MONO) },
        ),
        // Stereo panel — used for TOP_BOTTOM / LEFT_RIGHT content
        VideoSurfacePanelRegistration(
            VIDEO_PANEL_ID_STEREO,
            surfaceConsumer = { _, s ->
                stereoScreen = s
                if (exoPlayer != null && activePanelId == VIDEO_PANEL_ID_STEREO) {
                    exoPlayer?.setVideoSurface(s)
                    currentSurface = s
                }
                onSurfaceReady()
            },
            settingsCreator = { _ -> panelSettingsFor(VideoStereoMode.TOP_BOTTOM) },
        ),
        ViewPanelRegistration(
            SUBTITLE_PANEL_ID,
            { _, ctx -> createSubtitleView(ctx) },
            { UIPanelSettings() },
            { view, _, _ -> subtitleTextView = view as TextView },
        ),
    )

    override fun onSceneReady() {
        super.onSceneReady()
        scene.setReferenceSpace(ReferenceSpace.LOCAL_FLOOR)
        scene.setLightingEnvironment(Vector3(1f), Vector3(0f, 0f, 0f), -Vector3(1f, 3f, -2f))
        // Only the active panel is visible — prevents overlapping frozen frames
        videoPanelEntity = Entity.create(
            Panel(VIDEO_PANEL_ID_MONO, MeshCollision.NoCollision),
            Transform(poseFor360()),
            Visible(false),
        )
        stereoPanelEntity = Entity.create(
            Panel(VIDEO_PANEL_ID_STEREO, MeshCollision.NoCollision),
            Transform(poseFor360()),
            Visible(false),
        )
        subtitlePanelEntity = Entity.create(
            Panel(SUBTITLE_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(subtitlePanelWidth(), subtitlePanelHeight())),
            Transform(viewerSubtitlePose()),
            Visible(true),
        )
        suppressControllers()
    }

    override fun onSceneTick() {
        super.onSceneTick()
        subtitlePanelEntity?.setComponents(Transform(viewerSubtitlePose()), Visible(true))
        suppressControllers()
    }

    override fun onDestroy() {
        super.onDestroy()
        handler.removeCallbacksAndMessages(null)
        runCatching { unregisterReceiver(screenReceiver) }
        exoPlayer?.release(); exoPlayer = null
        currentSurface = null; monoSurface = null; stereoScreen = null
        subtitleTextView = null
        subtitlePanelEntity = null; videoPanelEntity = null; stereoPanelEntity = null
        Log.i(TAG, "Spatial playback destroyed")
    }

    // ── Input: Volume button combo → admin exit ────────────

    override fun dispatchKeyEvent(event: KeyEvent): Boolean {
        when (event.keyCode) {
            KeyEvent.KEYCODE_VOLUME_DOWN -> {
                if (event.action == KeyEvent.ACTION_DOWN) volDownHeldMs = now() else volDownHeldMs = 0
            }
            KeyEvent.KEYCODE_VOLUME_UP -> {
                if (event.action == KeyEvent.ACTION_DOWN) volUpHeldMs = now() else volUpHeldMs = 0
            }
        }
        if (volDownHeldMs > 0 && volUpHeldMs > 0 &&
            now() - minOf(volDownHeldMs, volUpHeldMs) >= ADMIN_EXIT_HOLD_MS) {
            Log.i(TAG, "Volume button combo held ${ADMIN_EXIT_HOLD_MS}ms — admin exit")
            volDownHeldMs = 0; volUpHeldMs = 0
            adminExit()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
    private fun now() = System.currentTimeMillis()

    // ── Playback ───────────────────────────────────────────

    // Single-item manual transition: intro loads alone; main is queued in pendingMainItem
    // and loaded only after intro STATE_ENDED fires. This prevents ExoPlayer's look-ahead
    // prefetch from decoding the main video's first keyframe while the intro is playing,
    // which was the root cause of the frame flash (issue B) regardless of video format.
    private var introPlayed: Boolean = true
    private var countedCurrentRun: Boolean = false
    private var currentVideoFileName: String? = null
    private var pendingMainItem: MediaItem? = null
    private var introFormat: VideoFormat? = null
    private var mainFormat: VideoFormat = VideoFormat.FLAT_2D

    /** Called when either panel surface is ready. Starts playback once both are ready. */
    private fun onSurfaceReady() {
        if (isFinishing) return
        val mono = monoSurface ?: return
        val stereo = stereoScreen ?: return
        if (exoPlayer != null) return  // already started

        val videoFileName = intent.getStringExtra(EXTRA_VIDEO_FILE_NAME) ?: return
        val videoFile = File(videoDir(), videoFileName)
        if (!videoFile.exists()) return
        currentVideoFileName = videoFileName
        countedCurrentRun = false
        val subtitlesEnabled = intent.getBooleanExtra(EXTRA_SUBTITLES_ENABLED, false)
        val introFileName = intent.getStringExtra(EXTRA_INTRO_VIDEO_FILE_NAME)

        // Detect formats
        mainFormat = mainFormatFromIntent()
        introFormat = null
        val introFile = introFileName?.let { File(videoDir(), it).takeIf { f -> f.exists() } }
        introFile?.let { introFormat = VideoFormat.fromFile(it) }

        // Build main media item
        val mainMediaItem = if (subtitlesEnabled)
            SubtitleResolver.buildMediaItem(videoFileName, true, videoFile.parentFile ?: videoDir())
        else MediaItem.fromUri(android.net.Uri.fromFile(videoFile))

        // Determine first format and panel
        val hasIntro = introFile != null
        val firstFormat = if (hasIntro && introFormat?.usesImmersive == true) introFormat!! else mainFormat
        activePanelId = panelIdFor(firstFormat)
        showPanel(activePanelId)
        val surface = if (activePanelId == VIDEO_PANEL_ID_MONO) mono else stereo
        currentSurface = surface

        // Queue main for manual transition — prevents prefetch flash on any format
        if (hasIntro) {
            pendingMainItem = mainMediaItem
            introPlayed = false
        } else {
            pendingMainItem = null
            introPlayed = true
        }

        val firstMediaItem = if (hasIntro)
            MediaItem.fromUri(android.net.Uri.fromFile(introFile))
        else mainMediaItem

        Log.i(TAG, "Playback starting — intro=${introFile?.name} introFmt=$introFormat mainFmt=$mainFormat panel=$activePanelId")

        val p = ExoPlayer.Builder(this).build().also { player ->
            exoPlayer = player
            player.addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(state: Int) {
                    if (state == Player.STATE_READY && player.playWhenReady && introPlayed && !countedCurrentRun) {
                        currentVideoFileName?.let { analyticsStore.recordPlay(it) }
                        countedCurrentRun = true
                    }
                    if (state == Player.STATE_ENDED) {
                        if (!introPlayed) {
                            // Intro ended — stop decoder to flush prefetch buffer, then
                            // load main from position 0. No flash regardless of format.
                            introPlayed = true
                            countedCurrentRun = false
                            val pending = pendingMainItem
                            if (pending == null) {
                                player.playWhenReady = false
                                player.pause()
                                return
                            }
                            player.stop()
                            player.clearMediaItems()
                            // Prepare the main item and seek to 0 BEFORE switching
                            // panels. This way the new panel's surface is only
                            // attached once the player is already positioned at 0,
                            // preventing any uninitialized-surface flash.
                            player.setMediaItem(pending)
                            player.prepare()
                            player.seekTo(0L)

                            val targetPanelId = panelIdFor(mainFormat)
                            if (targetPanelId != activePanelId) {
                                Log.i(TAG, "Panel switch: ${activePanelId}→${targetPanelId} (intro→main)")
                                activePanelId = targetPanelId
                                showPanel(targetPanelId)
                                val newSurface = if (targetPanelId == VIDEO_PANEL_ID_MONO) monoSurface!! else stereoScreen!!
                                currentSurface = newSurface
                                player.setVideoSurface(newSurface)
                            }

                            player.playWhenReady = true
                        } else {
                            // Main ended — stop playback (do not loop). Next visitor wake (onResume) restarts from beginning.
                            Log.i(TAG, "Main playback ended — stopping (no loop)")
                            player.playWhenReady = false
                            player.pause()
                            currentSubtitleText = ""
                            applySubtitleText("")
                        }
                    }
                }
                override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                    Log.e(TAG, "Player error: ${error.message}", error); finishKeepArmed()
                }
                override fun onCues(cues: List<Cue>) {
                    cueText(cues).let { currentSubtitleText = it; applySubtitleText(it) }
                }
            })
        }

        p.setVideoSurface(surface)
        p.setMediaItem(firstMediaItem, 0L)
        p.playWhenReady = true
        p.prepare()
        Log.i(TAG, "ExoPlayer prepared — single-item load, manual intro→main transition")
    }

    private fun panelIdFor(f: VideoFormat): Int = when (f.stereoMode) {
        VideoStereoMode.MONO -> VIDEO_PANEL_ID_MONO
        else -> VIDEO_PANEL_ID_STEREO
    }

    private fun showPanel(panelId: Int) {
        videoPanelEntity?.setComponents(Visible(panelId == VIDEO_PANEL_ID_MONO))
        stereoPanelEntity?.setComponents(Visible(panelId == VIDEO_PANEL_ID_STEREO))
    }

    // ── Subtitle rendering ─────────────────────────────────

    private fun createSubtitleView(context: Context): TextView {
        return TextView(context).apply {
            gravity = Gravity.CENTER
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            setTextColor(Color.WHITE)
            setTypeface(typeface, Typeface.BOLD)
            textSize = SUBTITLE_TEXT_SIZE_SP
            maxLines = SUBTITLE_MAX_LINES
            setLineSpacing(0f, 1.12f)
            setPadding(dp(context, 28), dp(context, 14), dp(context, 28), dp(context, 18))
            setShadowLayer(7f, 0f, 2f, Color.BLACK)
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(context, 20).toFloat()
                setColor(Color.argb(SUBTITLE_BACKGROUND_ALPHA, 0, 0, 0))
            }
            visibility = View.GONE
            isAllCaps = false
        }
    }

    private fun applySubtitleText(text: String) {
        subtitleTextView?.let { view ->
            if (text.isBlank()) {
                view.text = ""
                view.visibility = View.GONE
            } else {
                view.text = text
                view.visibility = View.VISIBLE
            }
        }
    }

    private fun cueText(cues: List<Cue>): String {
        return cues.filter { it.text != null }.joinToString("\n") { it.text.toString() }
    }

    private fun dp(context: Context, value: Int): Int {
        return (value * context.resources.displayMetrics.density).toInt()
    }

    private fun viewerSubtitlePose(): Pose {
        val viewerPose = scene.getViewerPose()
        val pos = viewerPose.t +
            viewerPose.forward().normalize() * SUBTITLE_DISTANCE_M -
            viewerPose.up().normalize() * subtitleDownOffset()
        return Pose(pos, viewerPose.q)
    }

    private fun subtitlePanelWidth(): Float =
        angularSizeToMeters(SUBTITLE_PANEL_WIDTH_DEGREES, SUBTITLE_DISTANCE_M)

    private fun subtitlePanelHeight(): Float =
        angularSizeToMeters(SUBTITLE_PANEL_HEIGHT_DEGREES, SUBTITLE_DISTANCE_M)

    private fun subtitleDownOffset(): Float =
        (SUBTITLE_DISTANCE_M * tan(degreesToRadians(SUBTITLE_VERTICAL_ANGLE_DEGREES))).toFloat()

    private fun angularSizeToMeters(degrees: Float, distanceMeters: Float): Float =
        (2.0 * distanceMeters * tan(degreesToRadians(degrees) / 2.0)).toFloat()

    private fun degreesToRadians(degrees: Float): Double = degrees * PI / 180.0

    // ── Exit ————————————————————————————————————————————————

    /** Deliberate exit (volume combo): tell MainActivity to disarm, then close.
     *  DataStore writes from this :vr process don't reach the main process reliably,
     *  so the main process does the disarm when it receives [MainActivity.EXTRA_ADMIN_EXIT]. */
    private fun adminExit() {
        if (isFinishing) return; isFinishing = true
        startActivity(
            Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                putExtra(MainActivity.EXTRA_ADMIN_EXIT, true)
            }
        )
        finish()
    }

    /** Ask the kiosk to start a fresh player, then end this process so the next player gets
     *  a clean :vr process and a normal launch (with VR focus). Used for a recreated
     *  instance and for a wake after a long sleep. */
    private fun handBackForCleanStart() {
        isFinishing = true
        startActivity(
            Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                putExtra(MainActivity.EXTRA_RELAUNCH_PLAYER, true)
            }
        )
        finish()
        // End now, before the kiosk's relaunch arrives, so it cannot land in this process
        // (two Spatial SDK sessions in one process lose the video).
        android.os.Process.killProcess(android.os.Process.myPid())
    }

    /** Close after a failure (missing file, player error). The kiosk stays armed,
     *  so the film is tried again on the next wake or boot. */
    private fun finishKeepArmed() {
        if (isFinishing) return; isFinishing = true
        // Tell the kiosk this player failed, so it does not start the film again at once
        // (it would fail again); the next wake or boot tries again.
        startActivity(
            Intent(this, MainActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                putExtra(MainActivity.EXTRA_PLAYER_FAILED, true)
            }
        )
        finish()
    }

    // ── Format helpers ─────────────────────────────────────

    private fun mainFormatFromIntent() = VideoFormat(
        projection = intent.getStringExtra(EXTRA_PROJECTION)
            ?.let { runCatching { VideoProjection.valueOf(it) }.getOrNull() } ?: VideoProjection.EQUIRECT_360,
        stereoMode = intent.getStringExtra(EXTRA_STEREO_MODE)
            ?.let { runCatching { VideoStereoMode.valueOf(it) }.getOrNull() } ?: VideoStereoMode.MONO,
    )

    private fun panelSettingsFor(stereo: VideoStereoMode): MediaPanelSettings {
        return MediaPanelSettings(
            shape = Equirect360ShapeOptions(SPHERE_RADIUS),
            display = when (stereo) {
                VideoStereoMode.MONO -> PixelDisplayOptions(4320, 2160)
                else -> PixelDisplayOptions(4320, 4320)
            },
            rendering = MediaPanelRenderOptions(
                stereoMode = when (stereo) {
                    VideoStereoMode.MONO -> StereoMode.None
                    VideoStereoMode.LEFT_RIGHT -> StereoMode.LeftRight
                    VideoStereoMode.TOP_BOTTOM -> StereoMode.UpDown
                },
                zIndex = -1,
            ),
        )
    }

    private fun poseFor360() = Pose(Vector3(0f, 0f, 0f))

    private fun suppressControllers() {
        videoPanelEntity?.let { e ->
            e.dataModel.queryAll(intArrayOf(Controller.id), intArrayOf())?.forEach { id ->
                Entity(e.dataModel, id).setComponents(Visible(false))
            }
        }
        stereoPanelEntity?.let { e ->
            e.dataModel.queryAll(intArrayOf(Controller.id), intArrayOf())?.forEach { id ->
                Entity(e.dataModel, id).setComponents(Visible(false))
            }
        }
    }

    companion object {
        private const val TAG = "KioskSpatialPlayback"
        const val EXTRA_VIDEO_FILE_NAME = "video_file_name"
        const val EXTRA_VIDEO_DIR = "video_dir"
        const val EXTRA_PROJECTION = "video_projection"
        const val EXTRA_STEREO_MODE = "video_stereo_mode"
        const val EXTRA_SUBTITLES_ENABLED = "subtitles_enabled"
        const val EXTRA_INTRO_VIDEO_FILE_NAME = "intro_video_file_name"
        /** elapsedRealtime() when the kiosk launched this player; tells a fresh launch from a recreation. */
        const val EXTRA_LAUNCH_ELAPSED = "launch_elapsed"
        private const val STALE_LAUNCH_MS = 60_000L
        /** After this long asleep the player releases itself; a wake after a longer sleep
         *  (if the release did not run) starts a fresh player process. */
        private const val LONG_SLEEP_MS = 15 * 60_000L
        /** A wake with more native heap than this starts a fresh player process. */
        private const val FRESH_PLAYER_HEAP_MB = 700L
    }
}
