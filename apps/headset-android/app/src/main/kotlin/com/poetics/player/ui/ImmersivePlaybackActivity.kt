package com.poetics.player.ui

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.Gravity
import android.view.Surface
import android.view.View
import android.widget.TextView
import androidx.media3.common.MediaItem
import androidx.media3.common.Tracks
import androidx.media3.common.Player
import androidx.media3.common.PlaybackException
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import com.meta.spatial.core.Entity
import com.meta.spatial.core.Pose
import com.meta.spatial.core.SpatialFeature
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.ReferenceSpace
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.AppSystemActivity
import com.meta.spatial.toolkit.Controller
import com.meta.spatial.toolkit.ControllerType
import com.meta.spatial.toolkit.Equirect180ShapeOptions
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.MediaPanelRenderOptions
import com.meta.spatial.toolkit.MediaPanelShapeOptions
import com.meta.spatial.toolkit.MediaPanelSettings
import com.meta.spatial.toolkit.MeshCollision
import com.meta.spatial.toolkit.Panel
import com.meta.spatial.toolkit.PanelDimensions
import com.meta.spatial.toolkit.PanelRegistration
import com.meta.spatial.toolkit.PixelDisplayOptions
import com.meta.spatial.toolkit.QuadShapeOptions
import com.meta.spatial.toolkit.UIPanelSettings
import com.meta.spatial.toolkit.Transform
import com.meta.spatial.toolkit.ViewPanelRegistration
import com.meta.spatial.toolkit.VideoSurfacePanelRegistration
import com.meta.spatial.toolkit.Visible
import com.meta.spatial.vr.VRFeature
import com.poetics.player.Constants
import com.poetics.player.playback.MediaFiles
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.PlaybackState
import com.poetics.player.playback.SidecarSubtitleParser
import com.poetics.player.playback.SidecarSubtitleAsset
import com.poetics.player.playback.SubtitleResolver
import com.poetics.player.playback.SubtitleTrackSelector
import com.poetics.player.playback.TimedSubtitleCue
import com.poetics.player.playback.CachedVideoFormatResolver
import com.poetics.player.playback.VideoFormat
import com.poetics.player.playback.VideoProjection
import com.poetics.player.playback.VideoFormatResolver
import com.poetics.player.playback.VideoStereoMode
import com.poetics.player.playback.VrPlaybackBridge
import com.poetics.player.service.HeartbeatService
import com.meta.spatial.core.Vector2
import java.io.File
import kotlin.math.PI
import kotlin.math.tan

/**
 * Immersive 360° video playback activity.
 *
 * Launched by PlaybackManager when the video type is SPHERICAL_360.
 * Uses the Meta Spatial SDK to project equirectangular video onto a sphere
 * surrounding the user, with native head tracking from the Quest OS.
 *
 * Receives:
 *   - EXTRA_VIDEO_FILE_NAME: filename (resolved against VIDEO_DIR)
 *   - EXTRA_EXPERIENCE_ID: for heartbeat telemetry
 *
 * When playback finishes or is stopped, this activity finishes and returns
 * control to the main 2D panel activity.
 */
class ImmersivePlaybackActivity : AppSystemActivity() {

    companion object {
        private const val TAG = "ImmersivePlayback"
        const val EXTRA_VIDEO_FILE_NAME = "video_file_name"
        const val EXTRA_EXPERIENCE_ID = "experience_id"
        const val EXTRA_INTRO_VIDEO_FILE_NAMES = "intro_video_file_names"
        const val EXTRA_PLAYBACK_QUEUE_REMAINING = "playback_queue_remaining"
        const val EXTRA_SUBTITLE_ENABLED = "subtitle_enabled"
        const val EXTRA_SUBTITLE_LANGUAGE = "subtitle_language"
        private const val EXTRA_SURFACE_RETRY_COUNT = "surface_retry_count"
        private const val VIDEO_PANEL_ID = 1001
        private const val SUBTITLE_PANEL_ID = 1002
        // Large sphere radius — surrounds the user completely
        private const val SPHERE_RADIUS = 300.0f
        private const val FLAT_PANEL_WIDTH = 4.0f
        private const val FLAT_PANEL_HEIGHT = 2.25f
        private const val FLAT_PANEL_DISTANCE = -3.0f
        private const val FLAT_PANEL_HEIGHT_FROM_FLOOR = 1.4f
        private const val SUBTITLE_DISTANCE_M = 5.8f
        private const val SUBTITLE_VERTICAL_ANGLE_DEGREES = 7.0f
        private const val SUBTITLE_PANEL_WIDTH_DEGREES = 34.0f
        private const val SUBTITLE_PANEL_HEIGHT_DEGREES = 7.4f
        private const val SUBTITLE_TEXT_SIZE_SP = 17.0f
        private const val SUBTITLE_BACKGROUND_ALPHA = 90
        private const val MONO_SPHERE_SURFACE_WIDTH = 3840
        private const val MONO_SPHERE_SURFACE_HEIGHT = 1920
        private const val STEREO_SPHERE_SURFACE_WIDTH = 1920
        private const val STEREO_SPHERE_SURFACE_HEIGHT = 1920
        // How often to update the bridge file with position data (ms)
        private const val POSITION_UPDATE_INTERVAL_MS = 500L
        private const val LIFECYCLE_PAUSE_GRACE_MS = 1_500L
        private const val END_OF_ITEM_GRACE_MS = 250L
    }

    private var exoPlayer: ExoPlayer? = null
    private var videoPanelEntity: Entity? = null
    private var subtitlePanelEntity: Entity? = null
    private var subtitleTextView: TextView? = null
    private var currentSubtitleText: String = ""
    private var sidecarSubtitleCues: List<TimedSubtitleCue> = emptyList()
    private var availableSidecars: List<SidecarSubtitleAsset> = emptyList()
    private var currentSubtitlePreferences: SubtitlePreferences = SubtitlePreferences()
    private var activeSidecarSubtitleId: String? = null
    private var currentSurface: Surface? = null
    private var pausedByLifecycle: Boolean = false
    private var returnToIdleRequested: Boolean = false
    private var pendingQueuedLaunchIntent: Intent? = null
    private var terminalPositionHandled: Boolean = false
    private var completionFallbackVideoFileName: String? = null
    private val handler = Handler(Looper.getMainLooper())
    private val videoFormatResolver: VideoFormatResolver by lazy {
        CachedVideoFormatResolver.create(this)
    }

    private val lifecyclePauseRunnable = Runnable {
        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isInteractive = powerManager?.isInteractive != false
        if (!isFinishing && exoPlayer != null && !isInteractive) {
            Log.i(TAG, "Lifecycle pause persisted — pausing immersive playback and signaling headset sleep")
            exoPlayer?.pause()
            pausedByLifecycle = true
            updateBridgeState()
            HeartbeatService.signalHeadsetSleep(this)
        } else if (!isFinishing && exoPlayer != null) {
            Log.i(TAG, "Lifecycle pause persisted while device is still interactive — keeping immersive playback running")
        }
    }

    private val completionFallbackRunnable = Runnable {
        val player = exoPlayer ?: return@Runnable
        if (isFinishing || terminalPositionHandled) return@Runnable

        terminalPositionHandled = true
        Log.i(
            TAG,
            "Timed completion fallback fired for ${videoFileNameFromIntent()} current=${player.currentPosition} duration=${player.duration}",
        )
        clearSubtitleOverlay()
        if (!playNextQueuedItemIfNeeded()) {
            returnToIdle()
            finish()
        }
    }

    private fun currentVideoFormat(): VideoFormat {
        return VideoFormat.fromNames(
            intent?.getStringExtra(VideoFormat.EXTRA_PROJECTION),
            intent?.getStringExtra(VideoFormat.EXTRA_STEREO_MODE),
        )
    }

    private fun videoFileNameFromIntent(): String? {
        return intent?.getStringExtra(EXTRA_VIDEO_FILE_NAME)
    }

    private fun subtitlePreferencesFromIntent(): SubtitlePreferences {
        return SubtitlePreferences(
            enabled = intent?.getBooleanExtra(EXTRA_SUBTITLE_ENABLED, false) == true,
            language = intent?.getStringExtra(EXTRA_SUBTITLE_LANGUAGE),
        )
    }

    private fun remainingPlaybackQueueFromIntent(): List<String> {
        return intent?.getStringArrayListExtra(EXTRA_PLAYBACK_QUEUE_REMAINING).orEmpty()
    }

    private fun intentForQueuedItem(
        videoFileName: String,
        remainingQueue: List<String>,
        format: VideoFormat,
        surfaceRetryCount: Int = 0,
    ): Intent {
        return Intent(this, ImmersivePlaybackActivity::class.java).apply {
            putExtra(EXTRA_VIDEO_FILE_NAME, videoFileName)
            putExtra(EXTRA_EXPERIENCE_ID, intent?.getStringExtra(EXTRA_EXPERIENCE_ID))
            putStringArrayListExtra(EXTRA_PLAYBACK_QUEUE_REMAINING, ArrayList(remainingQueue))
            putExtra(EXTRA_SUBTITLE_ENABLED, currentSubtitlePreferences.enabled)
            putExtra(EXTRA_SUBTITLE_LANGUAGE, currentSubtitlePreferences.language)
            putExtra(EXTRA_SURFACE_RETRY_COUNT, surfaceRetryCount)
            putExtra(VideoFormat.EXTRA_PROJECTION, format.projection.name)
            putExtra(VideoFormat.EXTRA_STEREO_MODE, format.stereoMode.name)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
    }

    private fun surfaceRetryCountFromIntent(): Int {
        return intent?.getIntExtra(EXTRA_SURFACE_RETRY_COUNT, 0) ?: 0
    }

    private fun createPlayerIfNeeded(surface: Surface): ExoPlayer {
        val renderersFactory = DefaultRenderersFactory(this@ImmersivePlaybackActivity)
            .setEnableDecoderFallback(true)
        return exoPlayer ?: ExoPlayer.Builder(this@ImmersivePlaybackActivity, renderersFactory).build().also { player ->
            exoPlayer = player
            player.setVideoSurface(surface)
            player.repeatMode = Player.REPEAT_MODE_OFF
            player.addListener(object : Player.Listener {
                override fun onTracksChanged(tracks: Tracks) {
                    SubtitleTrackSelector.apply(player, currentSubtitlePreferences, tracks)
                    syncSelectedSidecarOverlay(player.currentTracks)
                }

                override fun onCues(cueGroup: CueGroup) {
                    Log.i(TAG, "onCues count=${cueGroup.cues.size} text='${cueText(cueGroup.cues)}'")
                    updateSubtitleOverlay(cueGroup.cues)
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    scheduleCompletionFallbackIfNeeded(player)
                    if (playbackState == Player.STATE_ENDED) {
                        cancelCompletionFallback()
                        clearSubtitleOverlay()
                        if (playNextQueuedItemIfNeeded()) return
                        updateBridgeState()
                        Log.i(TAG, "Playback finished — closing immersive activity")
                        returnToIdle()
                        finish()
                        return
                    }
                    updateBridgeState()
                }

                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    scheduleCompletionFallbackIfNeeded(player)
                    updateBridgeState()
                }

                override fun onPlayerError(error: PlaybackException) {
                    if (retryCurrentItemAfterSurfaceErrorIfNeeded(error)) {
                        return
                    }
                    cancelCompletionFallback()
                    Log.e(TAG, "Immersive player error: ${error.message}", error)
                    writeBridgeState(PlaybackState.ERROR)
                    returnToIdle()
                    finish()
                }
            })
        }
    }

    private fun startPlaybackFromIntent(surface: Surface) {
        val videoFileName = videoFileNameFromIntent() ?: run {
            Log.e(TAG, "No video file name in intent")
            writeBridgeState(PlaybackState.ERROR)
            finish()
            return
        }

        val videoFile = MediaFiles.resolve(File(Constants.VIDEO_DIR), videoFileName)
        if (videoFile?.isFile != true) {
            Log.e(TAG, "Video file missing or outside the media directory")
            writeBridgeState(PlaybackState.ERROR)
            finish()
            return
        }

        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        currentSubtitlePreferences = subtitlePreferencesFromIntent()
        activeSidecarSubtitleId = null
        sidecarSubtitleCues = emptyList()
        terminalPositionHandled = false

        val wasExistingPlayer = exoPlayer != null
        val player = createPlayerIfNeeded(surface)
        player.setVideoSurface(surface)
        if (wasExistingPlayer) {
            player.stop()
            player.clearMediaItems()
        }
        player.repeatMode = Player.REPEAT_MODE_OFF
        clearSubtitleOverlay()
        val preparedSubtitles = SubtitleResolver.preparePlayback(videoFileName, currentSubtitlePreferences)
        availableSidecars = preparedSubtitles.sidecars
        SubtitleTrackSelector.apply(player, currentSubtitlePreferences)
        val mediaItem = preparedSubtitles.mediaItem
        val remainingQueue = remainingPlaybackQueueFromIntent()
        Log.i(
            TAG,
            "Starting immersive item current=$videoFileName remainingQueue=$remainingQueue",
        )
        Log.i(
            TAG,
            "Prepared media item for $videoFileName with " +
                "${mediaItem.localConfiguration?.subtitleConfigurations?.size ?: 0} subtitle configuration(s)"
        )
        player.setMediaItem(mediaItem, 0L)
        player.playWhenReady = true
        player.prepare()

        pausedByLifecycle = false
        updateBridgeState()
        handler.post(positionUpdater)

        Log.i(TAG, "Playing immersive video from start: $videoFileName with ${currentVideoFormat()}")
    }

    private fun playNextQueuedItemIfNeeded(): Boolean {
        val remainingQueue = ArrayDeque(remainingPlaybackQueueFromIntent())
        while (remainingQueue.isNotEmpty()) {
            val nextVideoFileName = remainingQueue.removeFirst()
            val nextVideoFile = MediaFiles.resolve(File(Constants.VIDEO_DIR), nextVideoFileName)
            if (nextVideoFile?.isFile != true) {
                Log.w(TAG, "Queued immersive item missing or invalid, skipping")
                continue
            }

            val nextFormat = videoFormatResolver.resolve(nextVideoFile).format
            if (!nextFormat.usesImmersiveActivity) {
                Log.w(TAG, "Queued item is not immersive, skipping: $nextVideoFileName ($nextFormat)")
                continue
            }

            Log.i(
                TAG,
                "Playback item finished — relaunching next queued item $nextVideoFileName with $nextFormat remaining=${remainingQueue.toList()}",
            )
            cancelCompletionFallback()
            if (nextFormat == currentVideoFormat()) {
                Log.i(
                    TAG,
                    "Queued immersive item matches current format — continuing in current activity for $nextVideoFileName",
                )
                setIntent(intentForQueuedItem(nextVideoFileName, remainingQueue.toList(), nextFormat))
                currentSurface?.let { surface ->
                    writeBridgeState(PlaybackState.LOADING)
                    startPlaybackFromIntent(surface)
                } ?: run {
                    pendingQueuedLaunchIntent = intentForQueuedItem(nextVideoFileName, remainingQueue.toList(), nextFormat)
                    finish()
                }
                return true
            }
            // Keep the main process in an in-flight state until the fresh immersive
            // instance publishes its own playback state for the next item.
            writeBridgeState(PlaybackState.LOADING)
            pendingQueuedLaunchIntent = intentForQueuedItem(nextVideoFileName, remainingQueue.toList(), nextFormat)
            finish()
            return true
        }

        return false
    }

    private fun updateBridgeState() {
        val player = exoPlayer ?: return
        val positionSec = (player.currentPosition / 1000).toInt()
        val durationSec = durationSecondsFor(player)
        val state = when {
            player.playbackState == Player.STATE_BUFFERING -> PlaybackState.LOADING
            player.playbackState == Player.STATE_ENDED -> PlaybackState.FINISHED
            player.isPlaying -> PlaybackState.PLAYING
            else -> PlaybackState.PAUSED
        }
        VrPlaybackBridge.writeState(
            this@ImmersivePlaybackActivity,
            positionSec,
            durationSec,
            state
        )
    }

    private fun writeBridgeState(state: PlaybackState) {
        val player = exoPlayer
        VrPlaybackBridge.writeState(
            this@ImmersivePlaybackActivity,
            positionSeconds = ((player?.currentPosition ?: 0L) / 1000).toInt(),
            durationSeconds = player?.let { durationSecondsFor(it) } ?: 0,
            state = state,
        )
    }

    private fun durationSecondsFor(player: ExoPlayer): Int {
        val durationMs = player.duration
        return if (durationMs > 0L) {
            (durationMs / 1000).toInt()
        } else {
            0
        }
    }

    private fun scheduleCompletionFallbackIfNeeded(player: ExoPlayer) {
        val durationMs = player.duration
        val videoFileName = videoFileNameFromIntent()
        if (durationMs <= 0L || terminalPositionHandled || videoFileName.isNullOrBlank()) return
        if (completionFallbackVideoFileName == videoFileName) return

        completionFallbackVideoFileName = videoFileName
        val delayMs = durationMs + 1_000L
        Log.i(TAG, "Scheduling completion fallback for $videoFileName in ${delayMs}ms")
        handler.postDelayed(completionFallbackRunnable, delayMs)
    }

    private fun cancelCompletionFallback() {
        handler.removeCallbacks(completionFallbackRunnable)
        completionFallbackVideoFileName = null
    }

    private fun retryCurrentItemAfterSurfaceErrorIfNeeded(error: PlaybackException): Boolean {
        val retryCount = surfaceRetryCountFromIntent()
        val isSurfaceError = error.causeChainContainsMessage("obsolete surface") ||
            error.causeChainContainsMessage("surface has been released")
        if (!isSurfaceError || retryCount >= 1) {
            return false
        }

        val videoFileName = videoFileNameFromIntent() ?: return false
        Log.w(
            TAG,
            "Retrying immersive item after surface error video=$videoFileName retryCount=$retryCount",
            error,
        )
        cancelCompletionFallback()
        writeBridgeState(PlaybackState.LOADING)
        pendingQueuedLaunchIntent = Intent(this, ImmersivePlaybackActivity::class.java).apply {
            putExtras(
                intentForQueuedItem(
                    videoFileName = videoFileName,
                    remainingQueue = remainingPlaybackQueueFromIntent(),
                    format = currentVideoFormat(),
                    surfaceRetryCount = retryCount + 1,
                ),
            )
        }
        finish()
        return true
    }

    private fun Throwable.causeChainContainsMessage(fragment: String): Boolean {
        var current: Throwable? = this
        while (current != null) {
            if (current.message?.contains(fragment, ignoreCase = true) == true) {
                return true
            }
            current = current.cause
        }
        return false
    }

    private val positionUpdater = object : Runnable {
        override fun run() {
            val player = exoPlayer
            if (
                player != null &&
                !terminalPositionHandled &&
                player.duration > 0L &&
                player.currentPosition >= player.duration + END_OF_ITEM_GRACE_MS
            ) {
                terminalPositionHandled = true
                Log.i(
                    TAG,
                    "Playback position passed duration without ended callback; forcing completion current=${player.currentPosition} duration=${player.duration}",
                )
                clearSubtitleOverlay()
                if (!playNextQueuedItemIfNeeded()) {
                    returnToIdle()
                    finish()
                }
                return
            }

            // Check for commands from the main process (pause/stop)
            VrPlaybackBridge.readCommand(this@ImmersivePlaybackActivity)?.let { cmd ->
                Log.i(TAG, "Received cross-process command: $cmd")
                when (cmd) {
                    "pause" -> {
                        exoPlayer?.let { player ->
                            if (player.isPlaying) {
                                player.pause()
                                Log.i(TAG, "Paused 360° playback via bridge command")
                            }
                        }
                    }
                    "resume" -> {
                        exoPlayer?.let { player ->
                            if (!player.isPlaying) {
                                player.play()
                                Log.i(TAG, "Resumed 360° playback via bridge command")
                            }
                        }
                    }
                    "stop" -> {
                        Log.i(TAG, "Stopping 360° playback via bridge command")
                        returnToIdle()
                        finish()
                        return  // Don't schedule next update — activity is finishing
                    }
                    else -> {
                        if (cmd.startsWith("volume:")) {
                            val levelStr = cmd.removePrefix("volume:")
                            val level = levelStr.toFloatOrNull()
                            if (level != null) {
                                val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager
                                audioManager?.let { am ->
                                    val maxVol = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
                                    val target = (level.coerceIn(0f, 1f) * maxVol).toInt()
                                    am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
                                    Log.i(TAG, "Applied volume $target/$maxVol via bridge command")
                                }
                            }
                        }
                    }
                }
            }

            updateBridgeState()
            updateSidecarSubtitleOverlay()
            handler.postDelayed(this, POSITION_UPDATE_INTERVAL_MS)
        }
    }

    // ── Spatial SDK lifecycle ──────────────────────────────

    override fun registerFeatures(): List<SpatialFeature> {
        return listOf(VRFeature(this))
    }

    override fun registerPanels(): List<PanelRegistration> {
        return listOf(
            VideoSurfacePanelRegistration(
                VIDEO_PANEL_ID,
                surfaceConsumer = { entity, surface ->
                    Log.i(TAG, "Surface ready — initializing ExoPlayer")
                    currentSurface = surface
                    startPlaybackFromIntent(surface)
                },
                settingsCreator = { entity ->
                    val videoFormat = currentVideoFormat()
                    MediaPanelSettings(
                        shape = shapeFor(videoFormat),
                        display = displayFor(videoFormat),
                        rendering = MediaPanelRenderOptions(
                            stereoMode = stereoModeFor(videoFormat),
                            // Render behind all other layers (this is the sky sphere)
                            zIndex = if (videoFormat.projection == VideoProjection.FLAT) 0 else -1,
                        ),
                    )
                },
            ),
            ViewPanelRegistration(
                SUBTITLE_PANEL_ID,
                { _, context -> createSubtitleView(context) },
                { UIPanelSettings() },
                { view, _, _ ->
                    subtitleTextView = view as TextView
                    applySubtitleText(subtitleTextView!!, currentSubtitleText)
                },
            )
        )
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Log.i(TAG, "onCreate — starting immersive playback with ${currentVideoFormat()}")
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        Log.i(TAG, "onNewIntent — restarting immersive playback from position 0")
        setIntent(intent)
        pausedByLifecycle = false
        currentSurface?.let { surface -> startPlaybackFromIntent(surface) }
    }

    override fun onPause() {
        super.onPause()
        if (!isFinishing && exoPlayer != null) {
            Log.i(TAG, "onPause — waiting briefly before treating this as headset sleep")
            handler.removeCallbacks(lifecyclePauseRunnable)
            handler.postDelayed(lifecyclePauseRunnable, LIFECYCLE_PAUSE_GRACE_MS)
        }
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(lifecyclePauseRunnable)
        if (pausedByLifecycle && exoPlayer != null) {
            Log.i(TAG, "onResume after lifecycle pause — closing so kiosk wake can relaunch from start")
            HeartbeatService.signalHeadsetWake(this)
            finish()
        }
    }

    override fun onSceneReady() {
        super.onSceneReady()
        Log.i(TAG, "onSceneReady — configuring scene and spawning 360° panel")

        // Set reference space for proper head tracking
        scene.setReferenceSpace(ReferenceSpace.LOCAL_FLOOR)

        // Set up minimal lighting so the scene isn't black
        scene.setLightingEnvironment(
            ambientColor = Vector3(1.0f),
            sunColor = Vector3(0f, 0f, 0f),
            sunDirection = -Vector3(1.0f, 3.0f, -2.0f),
        )

        // Create the 360° video panel entity — visible immediately
        val videoFormat = currentVideoFormat()
        videoPanelEntity = Entity.create(
            Panel(VIDEO_PANEL_ID, MeshCollision.NoCollision),
            Transform(poseFor(videoFormat)),
            Visible(true),
        )
        subtitlePanelEntity = Entity.create(
            Panel(SUBTITLE_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(subtitlePanelWidth(), subtitlePanelHeight())),
            Transform(viewerSubtitlePose()),
            Visible(true),
        )
        suppressTrackedInputModels()
        Log.i(TAG, "Video panel entity created: $videoPanelEntity")
        Log.i(TAG, "Subtitle panel entity created: $subtitlePanelEntity")
    }

    override fun onSceneTick() {
        super.onSceneTick()
        subtitlePanelEntity?.setComponents(Transform(viewerSubtitlePose()), Visible(true))
        suppressTrackedInputModels()
    }

    override fun onDestroy() {
        Log.i(TAG, "onDestroy — releasing ExoPlayer")

        // Stop position updates
        handler.removeCallbacks(positionUpdater)
        handler.removeCallbacks(lifecyclePauseRunnable)
        cancelCompletionFallback()

        // Only clear the bridge file if we didn't end naturally (so the main process can read the FINISHED state)
        val bridgeData = VrPlaybackBridge.readPosition(this)
        if (pendingQueuedLaunchIntent == null &&
            bridgeData?.state != PlaybackState.FINISHED &&
            bridgeData?.state != PlaybackState.ERROR
        ) {
            VrPlaybackBridge.clear(this)
        }

        exoPlayer?.release()
        exoPlayer = null
        currentSurface = null
        subtitleTextView = null
        subtitlePanelEntity = null

        pendingQueuedLaunchIntent?.let { nextIntent ->
            Log.i(TAG, "onDestroy — launching queued immersive item in fresh activity instance")
            startActivity(nextIntent)
            pendingQueuedLaunchIntent = null
        }

        super.onDestroy()
    }

    private fun returnToIdle() {
        if (returnToIdleRequested || pausedByLifecycle) return

        returnToIdleRequested = true
        Log.i(TAG, "Returning control to MainActivity for idle lobby relaunch")
        // The compositor may remove this surface as soon as MainActivity starts,
        // before onDestroy runs. Detach the decoder before that transition.
        exoPlayer?.stop()
        exoPlayer?.clearVideoSurface()
        startActivity(
            Intent(this, MainActivity::class.java).apply {
                addFlags(
                    Intent.FLAG_ACTIVITY_CLEAR_TOP or
                        Intent.FLAG_ACTIVITY_SINGLE_TOP,
                )
            }
        )
    }

    private fun updateSubtitleOverlay(cues: List<Cue>) {
        if (sidecarSubtitleCues.isNotEmpty()) return

        currentSubtitleText = cueText(cues)

        subtitleTextView?.let { view ->
            applySubtitleText(view, currentSubtitleText)
        }
    }

    private fun updateSidecarSubtitleOverlay() {
        if (sidecarSubtitleCues.isEmpty()) return

        val player = exoPlayer ?: return
        val positionMs = player.currentPosition
        val subtitleText = sidecarSubtitleCues
            .asSequence()
            .filter { positionMs in it.startMs until it.endMs }
            .joinToString("\n") { it.text }

        if (subtitleText != currentSubtitleText) {
            Log.i(TAG, "sidecar subtitle at ${positionMs}ms text='$subtitleText'")
            currentSubtitleText = subtitleText
            subtitleTextView?.let { view -> applySubtitleText(view, subtitleText) }
        }
    }

    private fun syncSelectedSidecarOverlay(tracks: Tracks) {
        val selectedSidecar = SubtitleTrackSelector.selectedSidecar(tracks, availableSidecars)
        if (selectedSidecar?.id == activeSidecarSubtitleId) return

        activeSidecarSubtitleId = selectedSidecar?.id
        sidecarSubtitleCues = selectedSidecar?.let { loadSidecarSubtitleCues(it.file) } ?: emptyList()
        if (sidecarSubtitleCues.isEmpty()) {
            currentSubtitleText = ""
        }
    }

    private fun loadSidecarSubtitleCues(sidecarFile: File): List<TimedSubtitleCue> {
        if (!sidecarFile.exists()) {
            Log.i(TAG, "No sidecar subtitle file for immersive overlay: ${sidecarFile.absolutePath}")
            return emptyList()
        }

        return runCatching { SidecarSubtitleParser.parse(sidecarFile) }
            .onSuccess { cues ->
                Log.i(
                    TAG,
                    "Loaded ${cues.size} sidecar subtitle cue(s) from ${sidecarFile.absolutePath} " +
                        "length=${sidecarFile.length()} canRead=${sidecarFile.canRead()}"
                )
            }
            .onFailure { error ->
                Log.e(TAG, "Failed to load sidecar subtitle overlay from ${sidecarFile.absolutePath}", error)
            }
            .getOrDefault(emptyList())
    }

    private fun clearSubtitleOverlay() {
        currentSubtitleText = ""
        subtitleTextView?.let { view ->
            applySubtitleText(view, currentSubtitleText)
        }
    }

    private fun applySubtitleText(view: TextView, text: String) {
        if (text.isBlank()) {
            view.text = ""
            view.visibility = View.GONE
        } else {
            view.text = text
            view.visibility = View.VISIBLE
        }
    }

    private fun createSubtitleView(context: Context): TextView {
        return TextView(context).apply {
            subtitleTextView = this
            gravity = Gravity.CENTER
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            setTextColor(Color.WHITE)
            setTypeface(typeface, Typeface.BOLD)
            textSize = SUBTITLE_TEXT_SIZE_SP
            maxLines = 3
            setLineSpacing(0f, 1.12f)
            setPadding(dp(context, 28), dp(context, 14), dp(context, 28), dp(context, 18))
            setShadowLayer(7f, 0f, 2f, Color.BLACK)
            background = android.graphics.drawable.GradientDrawable().apply {
                cornerRadius = dp(context, 20).toFloat()
                setColor(Color.argb(SUBTITLE_BACKGROUND_ALPHA, 0, 0, 0))
            }
            visibility = View.GONE
            isAllCaps = false
            text = currentSubtitleText
        }
    }

    private fun cueText(cues: List<Cue>): String {
        return cues
            .asSequence()
            .mapNotNull { it.text?.toString()?.trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n")
    }

    private fun dp(context: Context, value: Int): Int {
        return (value * context.resources.displayMetrics.density).toInt()
    }

    private fun viewerSubtitlePose(): Pose {
        val viewerPose = scene.getViewerPose()
        val subtitlePosition = viewerPose.t +
            viewerPose.forward().normalize() * SUBTITLE_DISTANCE_M -
            viewerPose.up().normalize() * subtitleDownOffset()
        return Pose(subtitlePosition, viewerPose.q)
    }

    private fun subtitlePanelWidth(): Float {
        return angularSizeToMeters(SUBTITLE_PANEL_WIDTH_DEGREES, SUBTITLE_DISTANCE_M)
    }

    private fun subtitlePanelHeight(): Float {
        return angularSizeToMeters(SUBTITLE_PANEL_HEIGHT_DEGREES, SUBTITLE_DISTANCE_M)
    }

    private fun subtitleDownOffset(): Float {
        return (SUBTITLE_DISTANCE_M * tan(degreesToRadians(SUBTITLE_VERTICAL_ANGLE_DEGREES))).toFloat()
    }

    private fun angularSizeToMeters(degrees: Float, distanceMeters: Float): Float {
        return (2.0 * distanceMeters * tan(degreesToRadians(degrees) / 2.0)).toFloat()
    }

    private fun degreesToRadians(degrees: Float): Double {
        return degrees * PI / 180.0
    }

    private fun shapeFor(format: VideoFormat): MediaPanelShapeOptions {
        return when (format.projection) {
            VideoProjection.FLAT -> QuadShapeOptions(width = FLAT_PANEL_WIDTH, height = FLAT_PANEL_HEIGHT)
            VideoProjection.EQUIRECT_180 -> Equirect180ShapeOptions(radius = SPHERE_RADIUS)
            VideoProjection.EQUIRECT_360 -> Equirect360ShapeOptions(radius = SPHERE_RADIUS)
            VideoProjection.EAC -> Equirect360ShapeOptions(radius = SPHERE_RADIUS)
            VideoProjection.FISHEYE -> Equirect180ShapeOptions(radius = SPHERE_RADIUS)
        }
    }

    private fun stereoModeFor(format: VideoFormat): StereoMode {
        return when (format.stereoMode) {
            VideoStereoMode.MONO -> StereoMode.None
            VideoStereoMode.LEFT_RIGHT -> StereoMode.LeftRight
            VideoStereoMode.TOP_BOTTOM -> StereoMode.UpDown
        }
    }

    private fun displayFor(format: VideoFormat): PixelDisplayOptions {
        return if (format.projection == VideoProjection.FLAT) {
            PixelDisplayOptions(width = 1920, height = 1080)
        } else if (format.stereoMode == VideoStereoMode.TOP_BOTTOM || format.stereoMode == VideoStereoMode.LEFT_RIGHT) {
            PixelDisplayOptions(width = STEREO_SPHERE_SURFACE_WIDTH, height = STEREO_SPHERE_SURFACE_HEIGHT)
        } else {
            PixelDisplayOptions(width = MONO_SPHERE_SURFACE_WIDTH, height = MONO_SPHERE_SURFACE_HEIGHT)
        }
    }

    private fun poseFor(format: VideoFormat): Pose {
        return if (format.projection == VideoProjection.FLAT) {
            Pose(Vector3(0f, FLAT_PANEL_HEIGHT_FROM_FLOOR, FLAT_PANEL_DISTANCE))
        } else {
            Pose(Vector3(0f, 0f, 0f))
        }
    }

    private fun suppressTrackedInputModels() {
        val dataModel = videoPanelEntity?.dataModel ?: return
        val controllerEntityIds = dataModel.queryAll(intArrayOf(Controller.id), intArrayOf()) ?: return
        controllerEntityIds.forEach { entityId ->
            Entity(dataModel, entityId).setComponents(
                Controller(
                    buttonState = 0,
                    changedButtons = 0,
                    isActive = false,
                    type = ControllerType.CONTROLLER,
                    directTouchEnabled = false,
                    directTouchButtonState = 0,
                    laserEnabled = false,
                ),
                Visible(false),
            )
        }
    }
}
