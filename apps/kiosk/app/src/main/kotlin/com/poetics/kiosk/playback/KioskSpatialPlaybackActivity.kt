package com.poetics.kiosk.playback

import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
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
import java.io.File
import kotlin.math.PI
import kotlin.math.tan

class KioskSpatialPlaybackActivity : AppSystemActivity() {

    private var exoPlayer: ExoPlayer? = null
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
    private val lifecyclePauseRunnable = Runnable {
        val pm = getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (!isFinishing && exoPlayer != null && pm?.isInteractive == false) {
            Log.i(TAG, "Headset sleep — pausing playback")
            exoPlayer?.pause()
            pausedByLifecycle = true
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
        typeface = Typeface.create(Typeface.SANS_SERIF, Typeface.BOLD)
        Log.i(TAG, "onCreate — instance=${this.hashCode()} taskId=${taskId}")
        processIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        Log.i(TAG, "onNewIntent — replacing intent extras")
        setIntent(intent)
        processIntent(intent)
    }

    private fun processIntent(intent: Intent) {
        val videoFileName = intent.getStringExtra(EXTRA_VIDEO_FILE_NAME)
        if (videoFileName == null) {
            Log.e(TAG, "No video file name provided"); finish(); return
        }
        if (!File(Constants.VIDEO_DIR, videoFileName).exists()) {
            Log.e(TAG, "Video file not found: $videoFileName"); finish(); return
        }
        Log.i(TAG, "processIntent — video=$videoFileName format=${mainFormatFromIntent()}")
    }

    override fun onPause() {
        super.onPause()
        handler.removeCallbacks(lifecyclePauseRunnable)
        // Mark for resume handling, but don't pause the player —
        // keeping the decoder primed avoids rebuffering delay on wake.
        pausedByLifecycle = true
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(lifecyclePauseRunnable)
        if (pausedByLifecycle && exoPlayer != null) {
            Log.i(TAG, "Headset woke — playlist pre-buffered, seeking to start")
            pausedByLifecycle = false
            val p = exoPlayer!!
            currentSurface?.let { p.setVideoSurface(it) }
            // Full playlist is already loaded — seek is instant, no rebuffering
            p.seekTo(0, 0L)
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
            disarmAndFinish()
            return true
        }
        return super.dispatchKeyEvent(event)
    }
    private fun now() = System.currentTimeMillis()

    // ── Playback ───────────────────────────────────────────

    private var playlistSize: Int = 1
    private var introFormat: VideoFormat? = null
    private var mainFormat: VideoFormat = VideoFormat.FLAT_2D

    /** Called when either panel surface is ready. Starts playback once both are ready. */
    private fun onSurfaceReady() {
        val mono = monoSurface ?: return
        val stereo = stereoScreen ?: return
        if (exoPlayer != null) return  // already started

        val videoFileName = intent.getStringExtra(EXTRA_VIDEO_FILE_NAME) ?: return
        val videoFile = File(Constants.VIDEO_DIR, videoFileName)
        if (!videoFile.exists()) return
        val subtitlesEnabled = intent.getBooleanExtra(EXTRA_SUBTITLES_ENABLED, false)
        val introFileName = intent.getStringExtra(EXTRA_INTRO_VIDEO_FILE_NAME)

        // Detect formats
        mainFormat = mainFormatFromIntent()
        introFormat = null
        if (introFileName != null) {
            val introFile = File(Constants.VIDEO_DIR, introFileName)
            if (introFile.exists()) {
                introFormat = VideoFormat.fromFile(introFile)
            }
        }

        // Build playlist: intro (if present) → main video
        val items = mutableListOf<MediaItem>()
        if (introFileName != null) {
            val introFile = File(Constants.VIDEO_DIR, introFileName)
            if (introFile.exists()) {
                items.add(MediaItem.fromUri(android.net.Uri.fromFile(introFile)))
            }
        }
        val mainItem = if (subtitlesEnabled)
            SubtitleResolver.buildMediaItem(videoFileName, true, videoFile.parentFile ?: File(Constants.VIDEO_DIR))
        else MediaItem.fromUri(android.net.Uri.fromFile(videoFile))
        items.add(mainItem)
        playlistSize = items.size

        // Start on the surface matching the first item (intro if present, else main)
        val firstFormat = if (introFormat?.usesImmersive == true) introFormat!! else mainFormat
        activePanelId = panelIdFor(firstFormat)
        showPanel(activePanelId)
        val surface = if (activePanelId == VIDEO_PANEL_ID_MONO) mono else stereo
        currentSurface = surface

        Log.i(TAG, "Playback starting — intro=$introFileName introFmt=$introFormat mainFmt=$mainFormat panel=$activePanelId size=$playlistSize")

        val p = ExoPlayer.Builder(this).build().also { player ->
            exoPlayer = player
            player.addListener(object : Player.Listener {
                override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) {
                    val idx = player.currentMediaItemIndex
                    val targetPanelId = panelIdFor(formatForIndex(idx))
                    if (targetPanelId != activePanelId) {
                        Log.i(TAG, "Panel switch: ${activePanelId}→${targetPanelId} for idx=$idx")
                        player.playWhenReady = false
                        activePanelId = targetPanelId
                        showPanel(targetPanelId)
                        val newSurface = if (targetPanelId == VIDEO_PANEL_ID_MONO) monoSurface!! else stereoScreen!!
                        currentSurface = newSurface
                        player.setVideoSurface(newSurface)
                        player.playWhenReady = true
                    }
                }
                override fun onPlaybackStateChanged(state: Int) {
                    if (state == Player.STATE_ENDED) {
                        val firstPanelId = panelIdFor(formatForIndex(0))
                        if (firstPanelId != activePanelId) {
                            player.playWhenReady = false
                            activePanelId = firstPanelId
                            showPanel(firstPanelId)
                            val s = if (firstPanelId == VIDEO_PANEL_ID_MONO) monoSurface!! else stereoScreen!!
                            currentSurface = s
                            player.setVideoSurface(s)
                        }
                        player.seekToDefaultPosition(0)
                        player.playWhenReady = true
                    }
                }
                override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                    Log.e(TAG, "Player error: ${error.message}", error); disarmAndFinish()
                }
                override fun onCues(cues: List<Cue>) {
                    cueText(cues).let { currentSubtitleText = it; applySubtitleText(it) }
                }
            })
        }

        p.setVideoSurface(surface)
        p.setMediaItems(items, 0, 0L)
        p.playWhenReady = true
        p.prepare()
        Log.i(TAG, "Playback started — playlist pre-buffered, size=$playlistSize")
    }

    private fun formatForIndex(index: Int): VideoFormat {
        return if (index == 0 && introFormat?.usesImmersive == true) introFormat!! else mainFormat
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

    /** Finish spatial playback.
     *  MainActivity (main process) handles disarm + engine cleanup on resume. */
    private fun disarmAndFinish() {
        if (isFinishing) return; isFinishing = true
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
        const val EXTRA_PROJECTION = "video_projection"
        const val EXTRA_STEREO_MODE = "video_stereo_mode"
        const val EXTRA_SUBTITLES_ENABLED = "subtitles_enabled"
        const val EXTRA_INTRO_VIDEO_FILE_NAME = "intro_video_file_name"
    }
}
