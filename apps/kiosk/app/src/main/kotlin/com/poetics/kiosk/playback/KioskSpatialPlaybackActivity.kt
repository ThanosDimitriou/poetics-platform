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

    private val VIDEO_PANEL_ID = 1001
    private val SUBTITLE_PANEL_ID = 1002
    private val SPHERE_RADIUS = 300.0f
    private val FLAT_PANEL_WIDTH = 4.0f
    private val FLAT_PANEL_HEIGHT = 2.25f
    private val FLAT_PANEL_DISTANCE = -3.0f
    private val FLAT_PANEL_HEIGHT_FROM_FLOOR = 1.4f

    // Subtitle constants (from VR player)
    private val SUBTITLE_DISTANCE_M = 5.8f
    private val SUBTITLE_VERTICAL_ANGLE_DEGREES = 7.0f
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
        Log.i(TAG, "processIntent — video=$videoFileName format=${currentVideoFormat()}")
    }

    override fun onPause() {
        super.onPause()
        if (!isFinishing && exoPlayer != null) {
            handler.removeCallbacks(lifecyclePauseRunnable)
            handler.postDelayed(lifecyclePauseRunnable, LIFECYCLE_PAUSE_GRACE_MS)
        }
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(lifecyclePauseRunnable)
        if (pausedByLifecycle && exoPlayer != null) {
            Log.i(TAG, "Headset woke — seeking to 0 and resuming")
            pausedByLifecycle = false
            exoPlayer?.seekTo(0L)
            exoPlayer?.play()
        }
    }

    // ── Spatial SDK ────────────────────────────────────────

    override fun registerFeatures(): List<SpatialFeature> = listOf(VRFeature(this))

    override fun registerPanels(): List<PanelRegistration> = listOf(
        VideoSurfacePanelRegistration(
            VIDEO_PANEL_ID,
            surfaceConsumer = { _, s -> currentSurface = s; startPlayback(s) },
            settingsCreator = { _ ->
                val f = currentVideoFormat()
                MediaPanelSettings(
                    shape = shapeFor(f),
                    display = displayFor(f),
                    rendering = MediaPanelRenderOptions(
                        stereoMode = stereoModeFor(f),
                        zIndex = if (f.projection == VideoProjection.FLAT) 0 else -1,
                    ),
                )
            },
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
        val f = currentVideoFormat()
        videoPanelEntity = Entity.create(
            Panel(VIDEO_PANEL_ID, MeshCollision.NoCollision),
            Transform(poseFor(f)),
            Visible(true),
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
        currentSurface = null; subtitleTextView = null
        subtitlePanelEntity = null; videoPanelEntity = null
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

    private fun startPlayback(surface: Surface) {
        val videoFileName = intent.getStringExtra(EXTRA_VIDEO_FILE_NAME) ?: return
        val videoFile = File(Constants.VIDEO_DIR, videoFileName)
        if (!videoFile.exists()) return
        val subtitlesEnabled = intent.getBooleanExtra(EXTRA_SUBTITLES_ENABLED, false)

        val p = exoPlayer ?: ExoPlayer.Builder(this).build().also {
            exoPlayer = it
            it.addListener(object : Player.Listener {
                override fun onPlaybackStateChanged(state: Int) {
                    if (state == Player.STATE_ENDED) { disarmAndFinish() }
                }
                override fun onPlayerError(error: androidx.media3.common.PlaybackException) {
                    Log.e(TAG, "Player error: ${error.message}", error); disarmAndFinish()
                }
                override fun onCues(cues: List<Cue>) {
                    cueText(cues).let { text ->
                        currentSubtitleText = text
                        applySubtitleText(text)
                    }
                }
            })
        }

        p.setVideoSurface(surface)
        p.stop(); p.clearMediaItems()

        val mediaItem = if (subtitlesEnabled)
            SubtitleResolver.buildMediaItem(videoFileName, true, videoFile.parentFile ?: File(Constants.VIDEO_DIR))
        else MediaItem.fromUri(android.net.Uri.fromFile(videoFile))

        p.repeatMode = Player.REPEAT_MODE_OFF
        p.setMediaItem(mediaItem, 0L)
        p.playWhenReady = true
        p.prepare()
        Log.i(TAG, "Playback started: $videoFileName subtitles=$subtitlesEnabled")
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

    private fun currentVideoFormat() = VideoFormat(
        projection = intent.getStringExtra(EXTRA_PROJECTION)
            ?.let { runCatching { VideoProjection.valueOf(it) }.getOrNull() } ?: VideoProjection.EQUIRECT_360,
        stereoMode = intent.getStringExtra(EXTRA_STEREO_MODE)
            ?.let { runCatching { VideoStereoMode.valueOf(it) }.getOrNull() } ?: VideoStereoMode.MONO,
    )
    private fun shapeFor(f: VideoFormat): MediaPanelShapeOptions = when (f.projection) {
        VideoProjection.FLAT -> QuadShapeOptions(FLAT_PANEL_WIDTH, FLAT_PANEL_HEIGHT)
        VideoProjection.EQUIRECT_180 -> Equirect180ShapeOptions(SPHERE_RADIUS)
        VideoProjection.EQUIRECT_360 -> Equirect360ShapeOptions(SPHERE_RADIUS)
        VideoProjection.EAC -> Equirect360ShapeOptions(SPHERE_RADIUS)
        VideoProjection.FISHEYE -> Equirect180ShapeOptions(SPHERE_RADIUS)
    }
    private fun stereoModeFor(f: VideoFormat) = when (f.stereoMode) {
        VideoStereoMode.MONO -> StereoMode.None
        VideoStereoMode.LEFT_RIGHT -> StereoMode.LeftRight
        VideoStereoMode.TOP_BOTTOM -> StereoMode.UpDown
    }
    private fun displayFor(f: VideoFormat) = when {
        f.projection == VideoProjection.FLAT -> PixelDisplayOptions(1920, 1080)
        f.stereoMode == VideoStereoMode.TOP_BOTTOM || f.stereoMode == VideoStereoMode.LEFT_RIGHT ->
            PixelDisplayOptions(4320, 4320)
        else -> PixelDisplayOptions(4320, 2160)
    }
    private fun poseFor(f: VideoFormat) = when (f.projection) {
        VideoProjection.FLAT -> Pose(Vector3(0f, FLAT_PANEL_HEIGHT_FROM_FLOOR, FLAT_PANEL_DISTANCE))
        else -> Pose(Vector3(0f, 0f, 0f))
    }

    private fun suppressControllers() {
        videoPanelEntity?.let { e ->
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
    }
}
