package com.poetics.player.ui

import android.content.Context
import android.content.Intent
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.text.TextUtils
import android.util.Log
import android.view.Gravity
import android.view.Surface
import android.view.View
import android.widget.LinearLayout
import android.widget.ImageView
import android.widget.TextView
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.text.Cue
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import com.meta.spatial.core.Entity
import com.meta.spatial.core.Pose
import com.meta.spatial.core.Quaternion
import com.meta.spatial.core.SpatialFeature
import com.meta.spatial.core.Vector2
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.ReferenceSpace
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.AppSystemActivity
import com.meta.spatial.toolkit.Controller
import com.meta.spatial.toolkit.ControllerType
import com.meta.spatial.toolkit.Equirect180ShapeOptions
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.MediaPanelRenderOptions
import com.meta.spatial.toolkit.MediaPanelSettings
import com.meta.spatial.toolkit.MediaPanelShapeOptions
import com.meta.spatial.toolkit.MeshCollision
import com.meta.spatial.toolkit.Panel
import com.meta.spatial.toolkit.PanelDimensions
import com.meta.spatial.toolkit.PanelRegistration
import com.meta.spatial.toolkit.PixelDisplayOptions
import com.meta.spatial.toolkit.QuadShapeOptions
import com.meta.spatial.toolkit.Transform
import com.meta.spatial.toolkit.UIPanelSettings
import com.meta.spatial.toolkit.VideoSurfacePanelRegistration
import com.meta.spatial.toolkit.ViewPanelRegistration
import com.meta.spatial.toolkit.Visible
import com.meta.spatial.vr.VRFeature
import com.poetics.player.Constants
import com.poetics.player.PoeticsApp
import com.poetics.player.R
import com.poetics.player.kiosk.KioskManager
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.CachedVideoFormatResolver
import com.poetics.player.playback.PlaybackState
import com.poetics.player.playback.PlaybackSurfaceProvider
import com.poetics.player.playback.SidecarSubtitleAsset
import com.poetics.player.playback.SidecarSubtitleParser
import com.poetics.player.playback.SubtitleResolver
import com.poetics.player.playback.SubtitleTrackSelector
import com.poetics.player.playback.TimedSubtitleCue
import com.poetics.player.playback.VideoFormat
import com.poetics.player.playback.VideoFormatResolver
import com.poetics.player.playback.VideoProjection
import com.poetics.player.playback.VideoStereoMode
import com.poetics.player.service.HeartbeatService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import java.io.File
import kotlin.math.PI
import kotlin.math.tan

/**
 * Unified single-process activity replacing the previous 3-process architecture
 * (MainActivity + LobbyActivity + ImmersivePlaybackActivity).
 *
 * Extends [AppSystemActivity] (Meta Spatial SDK) and manages three scenes:
 *   - **Pairing**: 2D panel floating in VR for entering pair code
 *   - **Lobby**: Equirectangular environment + status panel (idle state)
 *   - **Playback**: 360°/180°/flat video sphere + subtitle overlay
 *
 * All playback uses ExoPlayer in the same process — no cross-process
 * bridge files, no VR session conflicts, no race conditions.
 */
class UnifiedActivity : AppSystemActivity(), PlaybackSurfaceProvider {

    companion object {
        private const val TAG = "UnifiedActivity"

        // Panel IDs
        private const val LOBBY_ENV_PANEL_ID = 2001
        private const val STATUS_PANEL_ID = 2002
        private const val PAIRING_PANEL_ID = 2003
        private const val ADMIN_PANEL_ID = 2004
        private const val VIDEO_PANEL_ID = 1001
        private const val SUBTITLE_PANEL_ID = 1002

        // Pairing panel
        private const val PAIRING_PANEL_WIDTH_M = 2.4f
        private const val PAIRING_PANEL_HEIGHT_M = 1.5f
        private const val PAIRING_PANEL_DISTANCE_M = 3.0f
        private const val PAIRING_PANEL_RISE_M = 0.2f

        // Admin panel
        private const val ADMIN_PANEL_WIDTH_M = 2.6f
        private const val ADMIN_PANEL_HEIGHT_M = 1.8f
        private const val ADMIN_PANEL_DISTANCE_M = 2.5f
        private const val ADMIN_PANEL_RISE_M = 0.3f

        // Lobby environment
        private const val SPHERE_RADIUS_M = 300.0f
        private const val TEXTURE_WIDTH = 3840
        private const val TEXTURE_HEIGHT = 1920

        // Status panel
        private const val STATUS_PANEL_WIDTH_M = 2.05f
        private const val STATUS_PANEL_HEIGHT_M = 1.00f
        private const val STATUS_PANEL_HEIGHT_WITH_HEADLINE_M = 1.32f
        private const val STATUS_PANEL_DISTANCE_M = 5.70f
        private const val STATUS_PANEL_RISE_M = 0.96f
        private const val STATUS_UPDATE_INTERVAL_MS = 1000L

        // Video playback
        private const val FLAT_PANEL_WIDTH = 4.0f
        private const val FLAT_PANEL_HEIGHT = 2.25f
        private const val FLAT_PANEL_DISTANCE = -3.0f
        private const val FLAT_PANEL_HEIGHT_FROM_FLOOR = 1.4f

        // Subtitle overlay
        private const val SUBTITLE_DISTANCE_M = 5.8f
        private const val SUBTITLE_VERTICAL_ANGLE_DEGREES = 7.0f
        private const val SUBTITLE_PANEL_WIDTH_DEGREES = 34.0f
        private const val SUBTITLE_PANEL_HEIGHT_DEGREES = 7.4f
        private const val SUBTITLE_TEXT_SIZE_SP = 17.0f
        private const val SUBTITLE_BACKGROUND_ALPHA = 90

        // Surface sizes
        private const val MONO_SPHERE_SURFACE_WIDTH = 3840
        private const val MONO_SPHERE_SURFACE_HEIGHT = 1920
        private const val STEREO_SPHERE_SURFACE_WIDTH = 1920
        private const val STEREO_SPHERE_SURFACE_HEIGHT = 1920

        // Timing
        private const val POSITION_UPDATE_INTERVAL_MS = 500L
        private const val LIFECYCLE_PAUSE_GRACE_MS = 1_500L
        private const val END_OF_ITEM_GRACE_MS = 250L
    }

    // ── Scene state ─────────────────────────────────────────

    enum class SceneState { PAIRING, LOBBY, PLAYBACK }

    @Volatile
    private var currentScene = SceneState.PAIRING

    // ── Entities ────────────────────────────────────────────

    private var lobbyEnvEntity: Entity? = null
    private var statusPanelEntity: Entity? = null
    private var pairingPanelEntity: Entity? = null
    private var adminPanelEntity: Entity? = null
    private var videoPanelEntity: Entity? = null
    private var subtitlePanelEntity: Entity? = null

    // ── Admin panel state ───────────────────────────────────

    @Volatile
    private var adminPanelVisible = false

    // ── Lobby status panel views ────────────────────────────

    private var statusHeadlineText: TextView? = null
    private var statusReadyText: TextView? = null
    private var statusPodText: TextView? = null
    private var statusConnectionDot: View? = null
    private var statusConnectionText: TextView? = null
    private var statusKioskText: TextView? = null
    private var anchoredStatusPose: Pose? = null

    // ── Lobby data (updated by HeartbeatService/ViewModel) ──

    private var lobbyPodId: String? = null
    private var lobbyConnectionStatus: String = "Polling mode"
    private var lobbyKioskExperienceName: String? = null

    // ── ExoPlayer (owned by this activity) ──────────────────

    private var exoPlayer: ExoPlayer? = null
    private var currentSurface: Surface? = null
    private var currentVideoFormat: VideoFormat = VideoFormat.FLAT_2D
    private var currentSubtitlePreferences: SubtitlePreferences = SubtitlePreferences()
    private var sidecarSubtitleCues: List<TimedSubtitleCue> = emptyList()
    private var availableSidecars: List<SidecarSubtitleAsset> = emptyList()
    private var activeSidecarSubtitleId: String? = null
    private var currentSubtitleText: String = ""
    private var subtitleTextView: TextView? = null
    private var pausedByLifecycle: Boolean = false
    private var terminalPositionHandled: Boolean = false
    private var completionFallbackVideoFileName: String? = null
    private var currentVideoFileName: String? = null
    private var currentExperienceId: String? = null
    private var playbackQueueRemaining: List<String> = emptyList()

    // ── Misc ────────────────────────────────────────────────

    private val handler = Handler(Looper.getMainLooper())
    private val activityScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private var pairingJob: Job? = null
    private lateinit var kioskManager: KioskManager
    private val mainViewModel: MainViewModel by lazy {
        MainViewModel(application)
    }
    private val videoFormatResolver: VideoFormatResolver by lazy {
        CachedVideoFormatResolver.create(this)
    }

    // ═══════════════════════════════════════════════════════
    //  SPATIAL SDK LIFECYCLE
    // ═══════════════════════════════════════════════════════

    override fun registerFeatures(): List<SpatialFeature> = listOf(VRFeature(this))

    override fun registerPanels(): List<PanelRegistration> {
        val panels = listOf(
            // Lobby environment sphere (equirectangular image)
            VideoSurfacePanelRegistration(
                LOBBY_ENV_PANEL_ID,
                surfaceConsumer = { _, surface -> drawLobbyEnvironment(surface) },
                settingsCreator = {
                    MediaPanelSettings(
                        shape = Equirect360ShapeOptions(radius = SPHERE_RADIUS_M),
                        display = PixelDisplayOptions(width = TEXTURE_WIDTH, height = TEXTURE_HEIGHT),
                        rendering = MediaPanelRenderOptions(
                            stereoMode = StereoMode.None,
                            zIndex = -2,
                        ),
                    )
                },
            ),
            // Status panel (view-based, shown in lobby)
            ViewPanelRegistration(
                STATUS_PANEL_ID,
                { _, context -> createStatusPanel(context) },
                { UIPanelSettings() },
                { _, _, _ -> updateStatusPanel() },
            ),
            // Video surface (360°/180°/flat)
            VideoSurfacePanelRegistration(
                VIDEO_PANEL_ID,
                surfaceConsumer = { _, surface ->
                    Log.i(TAG, "Video surface ready")
                    currentSurface = surface
                    if (currentScene == SceneState.PLAYBACK && currentVideoFileName != null) {
                        startPlaybackOnSurface(surface)
                    }
                },
                settingsCreator = {
                    MediaPanelSettings(
                        shape = shapeFor(currentVideoFormat),
                        display = displayFor(currentVideoFormat),
                        rendering = MediaPanelRenderOptions(
                            stereoMode = stereoModeFor(currentVideoFormat),
                            zIndex = if (currentVideoFormat.projection == VideoProjection.FLAT) 0 else -1,
                        ),
                    )
                },
            ),
            // Subtitle overlay panel
            ViewPanelRegistration(
                SUBTITLE_PANEL_ID,
                { _, context -> createSubtitleView(context) },
                { UIPanelSettings() },
                { view, _, _ ->
                    subtitleTextView = view as TextView
                    applySubtitleText(subtitleTextView!!, currentSubtitleText)
                },
            ),
            // Pairing panel (Compose-based VR panel)
            ViewPanelRegistration(
                PAIRING_PANEL_ID,
                { _, context -> createPairingPanel(context) },
                { UIPanelSettings() },
            ),
            // Admin panel (Compose-based VR panel)
            ViewPanelRegistration(
                ADMIN_PANEL_ID,
                { _, context -> createAdminPanel(context) },
                { UIPanelSettings() },
            ),
        )
        Log.i(TAG, "registerPanels() — registering ${panels.size} panels")
        return panels
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        kioskManager = KioskManager(this)
        Log.i(TAG, "onCreate — single-process unified activity")

        // Determine initial scene
        val app = application as PoeticsApp
        currentScene = if (runBlocking { app.secureStorage.hasToken() }) SceneState.LOBBY else SceneState.PAIRING

        // Watch playback state changes to switch scenes
        activityScope.launch {
            app.playbackManager.playbackState.collect { state ->
                when (state) {
                    PlaybackState.LOADING, PlaybackState.PLAYING, PlaybackState.PAUSED -> {
                        if (currentScene != SceneState.PLAYBACK) {
                            switchToPlayback()
                        }
                    }
                    PlaybackState.IDLE, PlaybackState.FINISHED -> {
                        if (currentScene == SceneState.PLAYBACK) {
                            switchToLobby()
                        }
                    }
                    PlaybackState.ERROR -> {
                        // Stay for a moment, then return to lobby
                        handler.postDelayed({ switchToLobby() }, 2000)
                    }
                }
            }
        }

        // Observe pod ID asynchronously (avoids runBlocking on main thread)
        activityScope.launch {
            mainViewModel.podId.collect { lobbyPodId = it }
        }
    }

    override fun onSceneReady() {
        super.onSceneReady()
        Log.i(TAG, "onSceneReady — configuring VR environment")

        // Register as the playback surface provider
        (application as PoeticsApp).playbackManager.surfaceProvider = this

        scene.setReferenceSpace(ReferenceSpace.LOCAL_FLOOR)
        scene.setLightingEnvironment(
            ambientColor = Vector3(1.0f),
            sunColor = Vector3(0f, 0f, 0f),
            sunDirection = -Vector3(1.0f, 3.0f, -2.0f),
        )

        // Create lobby environment (always present as backdrop)
        lobbyEnvEntity = Entity.create(
            Panel(LOBBY_ENV_PANEL_ID, MeshCollision.NoCollision),
            Transform(Pose(Vector3(0f, 0f, 0f))),
            Visible(true),
        )

        anchoredStatusPose = initialStatusPose()

        // Status panel
        statusPanelEntity = Entity.create(
            Panel(STATUS_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, currentStatusPanelHeightM())),
            Transform(anchoredStatusPose!!),
            Visible(currentScene == SceneState.LOBBY),
        )

        // Video panel (hidden initially)
        videoPanelEntity = Entity.create(
            Panel(VIDEO_PANEL_ID, MeshCollision.NoCollision),
            Transform(poseFor(currentVideoFormat)),
            Visible(false),
        )

        // Subtitle panel (hidden initially)
        subtitlePanelEntity = Entity.create(
            Panel(SUBTITLE_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(subtitlePanelWidth(), subtitlePanelHeight())),
            Transform(viewerSubtitlePose()),
            Visible(false),
        )

        // Pairing panel (shown only in PAIRING scene)
        // Hardcoded LOCAL_FLOOR position: 2m in front, at ~eye height
        pairingPanelEntity = Entity.create(
            Panel(PAIRING_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(PAIRING_PANEL_WIDTH_M, PAIRING_PANEL_HEIGHT_M)),
            Transform(Pose(Vector3(0f, 1.6f, -2.0f))),
            Visible(currentScene == SceneState.PAIRING),
        )
        Log.i(TAG, "Pairing panel created at (0, 1.6, -2) visible=${currentScene == SceneState.PAIRING}")

        // Admin panel (hidden initially, toggled via admin action)
        adminPanelEntity = Entity.create(
            Panel(ADMIN_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(ADMIN_PANEL_WIDTH_M, ADMIN_PANEL_HEIGHT_M)),
            Transform(Pose(Vector3(0f, 1.6f, -2.0f))),
            Visible(false),
        )

        // Start the heartbeat service if paired
        if (currentScene != SceneState.PAIRING) {
            startHeartbeatService()
        }

        // Start status panel updater
        handler.post(statusUpdater)

        Log.i(TAG, "Panels created: pairing=${pairingPanelEntity != null} admin=${adminPanelEntity != null} " +
            "status=${statusPanelEntity != null} video=${videoPanelEntity != null} " +
            "pairingVisible=${currentScene == SceneState.PAIRING}")

        applySceneVisibility()
        Log.i(TAG, "Scene ready — initial state: $currentScene")
    }

    override fun onSceneTick() {
        super.onSceneTick()
        // Keep subtitle overlay following viewer gaze during playback
        if (currentScene == SceneState.PLAYBACK) {
            subtitlePanelEntity?.setComponents(Transform(viewerSubtitlePose()), Visible(true))
            suppressTrackedInputModels()
        }
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(lifecyclePauseRunnable)
        if (pausedByLifecycle && exoPlayer != null) {
            Log.i(TAG, "onResume after lifecycle pause — closing so kiosk wake can relaunch from start")
            HeartbeatService.signalHeadsetWake(this)
            stopPlayback()
        }
        HeartbeatService.signalAppVisible(this)
        HeartbeatService.onAppResume()
    }

    override fun onPause() {
        super.onPause()
        if (!isFinishing && exoPlayer != null && currentScene == SceneState.PLAYBACK) {
            Log.i(TAG, "onPause — waiting briefly before treating as headset sleep")
            handler.removeCallbacks(lifecyclePauseRunnable)
            handler.postDelayed(lifecyclePauseRunnable, LIFECYCLE_PAUSE_GRACE_MS)
        }
    }

    override fun onDestroy() {
        // Unregister as playback surface provider
        val app = application as PoeticsApp
        if (app.playbackManager.surfaceProvider === this) {
            app.playbackManager.surfaceProvider = null
        }

        handler.removeCallbacks(positionUpdater)
        handler.removeCallbacks(statusUpdater)
        handler.removeCallbacks(lifecyclePauseRunnable)
        cancelCompletionFallback()
        activityScope.cancel()

        exoPlayer?.release()
        exoPlayer = null
        currentSurface = null
        subtitleTextView = null

        super.onDestroy()
    }

    // ═══════════════════════════════════════════════════════
    //  SCENE SWITCHING
    // ═══════════════════════════════════════════════════════

    private fun switchToLobby() {
        Log.i(TAG, "Switching to LOBBY scene")
        currentScene = SceneState.LOBBY
        applySceneVisibility()
    }

    private fun switchToPlayback() {
        Log.i(TAG, "Switching to PLAYBACK scene")
        currentScene = SceneState.PLAYBACK
        applySceneVisibility()
    }

    fun switchToPaired() {
        Log.i(TAG, "Pairing complete — switching to LOBBY scene")
        currentScene = SceneState.LOBBY
        startHeartbeatService()
        applySceneVisibility()
    }

    private fun applySceneVisibility() {
        val inLobby = currentScene == SceneState.LOBBY || currentScene == SceneState.PAIRING
        val inPlayback = currentScene == SceneState.PLAYBACK
        val inPairing = currentScene == SceneState.PAIRING

        lobbyEnvEntity?.setComponents(Visible(inLobby))
        statusPanelEntity?.setComponents(Visible(inLobby && currentScene == SceneState.LOBBY))
        pairingPanelEntity?.setComponents(Visible(inPairing))
        adminPanelEntity?.setComponents(Visible(adminPanelVisible && !inPlayback))
        videoPanelEntity?.setComponents(Visible(inPlayback))
        subtitlePanelEntity?.setComponents(Visible(inPlayback))

        // Update status panel layout
        if (inLobby) {
            statusPanelEntity?.setComponents(
                PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, currentStatusPanelHeightM())),
                Transform(anchoredStatusPose ?: initialStatusPose()),
                Visible(currentScene == SceneState.LOBBY),
            )
        }
    }

    /** Toggle the admin panel overlay. Called from the status panel or controller. */
    fun toggleAdminPanel() {
        adminPanelVisible = !adminPanelVisible
        Log.i(TAG, "Admin panel toggled: visible=$adminPanelVisible")
        adminPanelEntity?.setComponents(Visible(adminPanelVisible && currentScene != SceneState.PLAYBACK))
    }

    private fun dismissAdminPanel() {
        adminPanelVisible = false
        adminPanelEntity?.setComponents(Visible(false))
    }

    // ═══════════════════════════════════════════════════════
    //  PLAYBACK (ported from ImmersivePlaybackActivity)
    // ═══════════════════════════════════════════════════════

    /**
     * Called by PlaybackManager to start playback.
     * Replaces the old cross-process Intent launch.
     */
    override fun startPlayback(
        videoFileName: String,
        experienceId: String,
        format: VideoFormat,
        subtitlePreferences: SubtitlePreferences,
        introVideoFileNames: List<String>,
    ) {
        Log.i(TAG, "startPlayback: $videoFileName format=$format")
        currentVideoFormat = format
        currentVideoFileName = videoFileName
        currentExperienceId = experienceId
        currentSubtitlePreferences = subtitlePreferences
        playbackQueueRemaining = introVideoFileNames
        pausedByLifecycle = false
        terminalPositionHandled = false
        completionFallbackVideoFileName = null

        switchToPlayback()
        wakeForPlaybackLaunch()

        // If surface is already available, start immediately
        currentSurface?.let { startPlaybackOnSurface(it) }
    }

    private fun startPlaybackOnSurface(surface: Surface) {
        val videoFileName = currentVideoFileName ?: run {
            Log.e(TAG, "No video file name set")
            return
        }

        val videoFile = File(Constants.VIDEO_DIR, videoFileName)
        if (!videoFile.exists()) {
            Log.e(TAG, "Video file not found: ${videoFile.absolutePath}")
            return
        }

        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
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
        player.setMediaItem(preparedSubtitles.mediaItem, 0L)
        player.playWhenReady = true
        player.prepare()

        pausedByLifecycle = false
        updatePlaybackManagerState()
        handler.post(positionUpdater)

        Log.i(TAG, "Playing video: $videoFileName with $currentVideoFormat")
    }

    private fun createPlayerIfNeeded(surface: Surface): ExoPlayer {
        val renderersFactory = DefaultRenderersFactory(this)
            .setEnableDecoderFallback(true)
        return exoPlayer ?: ExoPlayer.Builder(this, renderersFactory).build().also { player ->
            exoPlayer = player
            player.setVideoSurface(surface)
            player.repeatMode = Player.REPEAT_MODE_OFF
            player.addListener(object : Player.Listener {
                override fun onTracksChanged(tracks: Tracks) {
                    SubtitleTrackSelector.apply(player, currentSubtitlePreferences, tracks)
                    syncSelectedSidecarOverlay(player.currentTracks)
                }

                override fun onCues(cueGroup: CueGroup) {
                    updateSubtitleOverlay(cueGroup.cues)
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    scheduleCompletionFallbackIfNeeded(player)
                    if (playbackState == Player.STATE_ENDED) {
                        cancelCompletionFallback()
                        clearSubtitleOverlay()
                        if (playNextQueuedItemIfNeeded()) return
                        updatePlaybackManagerState()
                        Log.i(TAG, "Playback finished — returning to lobby")
                        stopPlayback()
                        return
                    }
                    updatePlaybackManagerState()
                }

                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    scheduleCompletionFallbackIfNeeded(player)
                    updatePlaybackManagerState()
                }

                override fun onPlayerError(error: PlaybackException) {
                    cancelCompletionFallback()
                    Log.e(TAG, "Player error: ${error.message}", error)
                    val app = application as PoeticsApp
                    app.playbackManager.reportError(error.message ?: "Unknown playback error")
                    stopPlayback()
                }
            })
        }
    }

    override fun stopPlayback() {
        Log.i(TAG, "stopPlayback()")
        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        exoPlayer?.stop()
        exoPlayer?.clearMediaItems()
        clearSubtitleOverlay()

        currentVideoFileName = null
        currentExperienceId = null
        playbackQueueRemaining = emptyList()
        pausedByLifecycle = false
        terminalPositionHandled = false
        currentVideoFormat = VideoFormat.FLAT_2D

        switchToLobby()
    }

    override fun pausePlayback(): Boolean {
        val player = exoPlayer ?: return false
        if (!player.isPlaying) return false
        player.pause()
        updatePlaybackManagerState()
        return true
    }

    private fun updatePlaybackManagerState() {
        val player = exoPlayer ?: return
        val app = application as PoeticsApp
        val pm = app.playbackManager

        val positionSec = (player.currentPosition / 1000).toInt()
        val durationSec = if (player.duration > 0L) (player.duration / 1000).toInt() else 0
        val state = when {
            player.playbackState == Player.STATE_BUFFERING -> PlaybackState.LOADING
            player.playbackState == Player.STATE_ENDED -> PlaybackState.FINISHED
            player.isPlaying -> PlaybackState.PLAYING
            else -> PlaybackState.PAUSED
        }

        pm.updateFromUnifiedActivity(positionSec, durationSec, state, currentExperienceId, currentVideoFileName)
    }

    private fun playNextQueuedItemIfNeeded(): Boolean {
        val queue = ArrayDeque(playbackQueueRemaining)
        while (queue.isNotEmpty()) {
            val nextVideoFileName = queue.removeFirst()
            val nextVideoFile = File(Constants.VIDEO_DIR, nextVideoFileName)
            if (!nextVideoFile.exists()) {
                Log.w(TAG, "Queued item missing, skipping: $nextVideoFileName")
                continue
            }

            val nextFormat = videoFormatResolver.resolve(nextVideoFile).format
            Log.i(TAG, "Playing next queued item: $nextVideoFileName with $nextFormat")
            currentVideoFileName = nextVideoFileName
            currentVideoFormat = nextFormat
            playbackQueueRemaining = queue.toList()
            terminalPositionHandled = false
            completionFallbackVideoFileName = null

            currentSurface?.let { surface ->
                startPlaybackOnSurface(surface)
            }
            return true
        }
        return false
    }

    // ── Position updater (replaces VrPlaybackBridge polling) ──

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
                Log.i(TAG, "Playback position passed duration; forcing completion")
                clearSubtitleOverlay()
                if (!playNextQueuedItemIfNeeded()) {
                    stopPlayback()
                }
                return
            }

            updatePlaybackManagerState()
            updateSidecarSubtitleOverlay()
            handler.postDelayed(this, POSITION_UPDATE_INTERVAL_MS)
        }
    }

    private val lifecyclePauseRunnable = Runnable {
        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isInteractive = powerManager?.isInteractive != false
        if (!isFinishing && exoPlayer != null && !isInteractive) {
            Log.i(TAG, "Lifecycle pause persisted — pausing playback, signaling headset sleep")
            exoPlayer?.pause()
            pausedByLifecycle = true
            updatePlaybackManagerState()
            HeartbeatService.signalHeadsetSleep(this)
        }
    }

    private val completionFallbackRunnable = Runnable {
        val player = exoPlayer ?: return@Runnable
        if (isFinishing || terminalPositionHandled) return@Runnable
        terminalPositionHandled = true
        Log.i(TAG, "Timed completion fallback fired for $currentVideoFileName")
        clearSubtitleOverlay()
        if (!playNextQueuedItemIfNeeded()) {
            stopPlayback()
        }
    }

    private fun scheduleCompletionFallbackIfNeeded(player: ExoPlayer) {
        val durationMs = player.duration
        val videoFileName = currentVideoFileName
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

    // ═══════════════════════════════════════════════════════
    //  LOBBY (ported from LobbyActivity)
    // ═══════════════════════════════════════════════════════

    private var pairingPanelAnchored = false

    private val statusUpdater = object : Runnable {
        override fun run() {
            updateLobbyData()
            updateStatusPanel()

            // Once viewer tracking is ready, reposition pairing panel to face the user (upright)
            if (!pairingPanelAnchored && currentScene == SceneState.PAIRING) {
                val vp = scene.getViewerPose()
                if (vp.t.x != 0f || vp.t.y != 0f || vp.t.z != 0f) {
                    // Extract yaw from viewer quaternion to find the horizontal "look" direction
                    val q = vp.q
                    val yaw = kotlin.math.atan2(
                        2.0 * (q.w * q.y + q.x * q.z),
                        1.0 - 2.0 * (q.y * q.y + q.z * q.z)
                    ).toFloat()
                    // Forward direction (horizontal, in the direction the user is looking)
                    val fwd = Vector3(-kotlin.math.sin(yaw), 0f, -kotlin.math.cos(yaw))
                    val pos = vp.t + fwd * 3.0f + Vector3(0f, 0.2f, 0f)
                    // Panel faces back toward the viewer (rotate 180° from forward)
                    val panelYaw = yaw + kotlin.math.PI.toFloat()
                    val panelQ = Quaternion(
                        0f,
                        kotlin.math.sin(panelYaw / 2f),
                        0f,
                        kotlin.math.cos(panelYaw / 2f),
                    )
                    val pose = Pose(pos, panelQ)
                    pairingPanelEntity?.setComponents(
                        Transform(pose),
                        Visible(true),
                    )
                    pairingPanelAnchored = true
                    Log.i(TAG, "Pairing panel anchored: pos=$pos yaw=${Math.toDegrees(yaw.toDouble())}°")
                }
            }

            handler.postDelayed(this, STATUS_UPDATE_INTERVAL_MS)
        }
    }

    private fun updateLobbyData() {
        val app = application as PoeticsApp
        // lobbyPodId is updated asynchronously via activityScope observer in onCreate()
        val realtimeState = app.realtimeManager.connectionState.value
        lobbyConnectionStatus = when (realtimeState) {
            com.poetics.player.realtime.ConnectionState.CONNECTED -> "Live connected"
            com.poetics.player.realtime.ConnectionState.CONNECTING -> "Connecting"
            else -> "Polling mode"
        }
        lobbyKioskExperienceName = HeartbeatService.lastKiosk.value?.takeIf { it.enabled }?.experienceName
    }

    private fun drawLobbyEnvironment(surface: Surface) {
        runCatching {
            val bitmap = BitmapFactory.decodeResource(resources, R.drawable.lobby_v2)
                ?: error("Could not decode lobby_v2")
            val canvas = surface.lockCanvas(null)
            try {
                canvas.drawColor(Color.BLACK)
                canvas.drawBitmap(
                    bitmap,
                    null,
                    Rect(0, 0, canvas.width, canvas.height),
                    Paint(Paint.FILTER_BITMAP_FLAG or Paint.DITHER_FLAG),
                )
            } finally {
                surface.unlockCanvasAndPost(canvas)
                bitmap.recycle()
            }
        }.onFailure { error ->
            Log.e(TAG, "Failed to draw lobby environment", error)
        }
    }

    private fun createStatusPanel(context: Context): View {
        Log.i(TAG, "createStatusPanel() — factory called by SDK")
        val panelPaddingHorizontal = dp(context, 30)
        val panelPaddingVertical = dp(context, 24)

        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            )
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            setPadding(panelPaddingHorizontal, panelPaddingVertical, panelPaddingHorizontal, panelPaddingVertical)
            isClickable = false
            isFocusable = false
            background = GradientDrawable().apply {
                cornerRadius = dp(context, 18).toFloat()
                colors = intArrayOf(
                    Color.argb(77, 6, 8, 14),
                    Color.argb(70, 14, 18, 34),
                )
                orientation = GradientDrawable.Orientation.TOP_BOTTOM
                setStroke(dp(context, 1), Color.argb(72, 130, 198, 255))
            }

            addView(ImageView(context).apply {
                setImageResource(R.drawable.poetics_logo)
                adjustViewBounds = true
                scaleType = ImageView.ScaleType.FIT_CENTER
                alpha = 0.96f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(context, 104),
                ).apply {
                    bottomMargin = dp(context, 22)
                }
            })
            addView(statusTextView(context, 18f, Color.WHITE, Typeface.BOLD).apply {
                statusHeadlineText = this
                setShadowLayer(10f, 0f, 2f, Color.BLACK)
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = dp(context, 14)
                }
            })

            statusReadyText = statusTextView(context, 1f, Color.TRANSPARENT).apply { visibility = View.GONE }
            statusPodText = statusTextView(context, 11f, Color.argb(210, 232, 236, 244))
            statusConnectionText = statusTextView(context, 12f, Color.argb(232, 120, 188, 255))
            statusKioskText = statusTextView(context, 11f, Color.argb(188, 232, 236, 244))

            statusConnectionText?.apply {
                gravity = Gravity.CENTER_VERTICAL
                textAlignment = View.TEXT_ALIGNMENT_VIEW_START
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
            }

            addView(statusReadyText)
            addView(statusPodText)
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    bottomMargin = dp(context, 5)
                }
                addView(View(context).apply {
                    statusConnectionDot = this
                    background = GradientDrawable().apply {
                        shape = GradientDrawable.OVAL
                        setColor(Color.argb(255, 255, 196, 64))
                    }
                    layoutParams = LinearLayout.LayoutParams(dp(context, 10), dp(context, 10)).apply {
                        marginEnd = dp(context, 8)
                    }
                })
                addView(statusConnectionText)
            })
            addView(statusKioskText)
            updateStatusPanel()
        }
    }

    private fun updateStatusPanel() {
        val experienceName = lobbyKioskExperienceName?.takeIf { it.isNotBlank() }
        statusHeadlineText?.visibility = if (experienceName == null) View.GONE else View.VISIBLE
        statusHeadlineText?.text = experienceName?.let { "Kiosk: \"$it\"" } ?: ""

        statusReadyText?.visibility = View.GONE
        statusPodText?.text = "Pod ${lobbyPodId?.take(8) ?: "unknown"}"
        statusConnectionText?.text = lobbyConnectionStatus
        (statusConnectionDot?.background as? GradientDrawable)?.setColor(connectionStatusColor())

        statusKioskText?.visibility = View.GONE

        statusPanelEntity?.setComponents(
            PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, currentStatusPanelHeightM())),
            Transform(anchoredStatusPose ?: initialStatusPose()),
            Visible(currentScene == SceneState.LOBBY),
        )
    }

    private fun connectionStatusColor(): Int {
        val s = lobbyConnectionStatus.lowercase()
        return when {
            "live connected" in s || s == "connected" -> Color.argb(255, 72, 201, 126)
            "connecting" in s -> Color.argb(255, 255, 196, 64)
            else -> Color.argb(255, 236, 87, 87)
        }
    }

    private fun currentStatusPanelHeightM(): Float {
        return if (lobbyKioskExperienceName?.isNotBlank() == true) {
            STATUS_PANEL_HEIGHT_WITH_HEADLINE_M
        } else {
            STATUS_PANEL_HEIGHT_M
        }
    }

    private fun initialStatusPose(): Pose {
        val vp = scene.getViewerPose()
        val q = vp.q
        val yaw = kotlin.math.atan2(
            2.0 * (q.w * q.y + q.x * q.z),
            1.0 - 2.0 * (q.y * q.y + q.z * q.z)
        ).toFloat()
        val fwd = Vector3(-kotlin.math.sin(yaw), 0f, -kotlin.math.cos(yaw))
        val pos = vp.t + fwd * STATUS_PANEL_DISTANCE_M + Vector3(0f, STATUS_PANEL_RISE_M, 0f)
        val panelYaw = yaw + kotlin.math.PI.toFloat()
        val panelQ = Quaternion(0f, kotlin.math.sin(panelYaw / 2f), 0f, kotlin.math.cos(panelYaw / 2f))
        return Pose(pos, panelQ)
    }

    private fun statusTextView(
        context: Context,
        textSizeSp: Float,
        color: Int,
        typeface: Int = Typeface.NORMAL,
    ): TextView {
        return TextView(context).apply {
            gravity = Gravity.CENTER
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            setTextColor(color)
            setTypeface(Typeface.create("sans-serif", typeface))
            textSize = textSizeSp
            ellipsize = TextUtils.TruncateAt.END
            maxLines = 2
            includeFontPadding = false
            setShadowLayer(4f, 0f, 1f, Color.BLACK)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply {
                bottomMargin = dp(context, 5)
            }
        }
    }

    // ═══════════════════════════════════════════════════════
    //  PAIRING PANEL (Native View in VR)
    // ═══════════════════════════════════════════════════════

    private var pairingCodeInput: android.widget.EditText? = null
    private var pairingStatusText: TextView? = null
    private var pairingButton: TextView? = null

    private fun createPairingPanel(context: Context): View {
        Log.i(TAG, "createPairingPanel() — factory called by SDK")
        val panelPaddingH = dp(context, 40)
        val panelPaddingV = dp(context, 32)

        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT,
            )
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
            setPadding(panelPaddingH, panelPaddingV, panelPaddingH, panelPaddingV)
            background = GradientDrawable().apply {
                cornerRadius = dp(context, 18).toFloat()
                colors = intArrayOf(
                    Color.argb(220, 10, 12, 22),
                    Color.argb(200, 14, 18, 34),
                )
                orientation = GradientDrawable.Orientation.TOP_BOTTOM
                setStroke(dp(context, 1), Color.argb(72, 130, 198, 255))
            }

            // Logo
            addView(ImageView(context).apply {
                setImageResource(R.drawable.poetics_logo)
                adjustViewBounds = true
                scaleType = ImageView.ScaleType.FIT_CENTER
                alpha = 0.96f
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    dp(context, 80),
                ).apply {
                    bottomMargin = dp(context, 28)
                }
            })

            // Heading
            addView(TextView(context).apply {
                text = "Enter Pair Code"
                setTextColor(Color.WHITE)
                textSize = 22f
                setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(context, 8) }
            })

            // Subtitle
            addView(TextView(context).apply {
                text = "Enter the 6-digit code shown on the operator dashboard"
                setTextColor(Color.argb(180, 200, 210, 230))
                textSize = 13f
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(context, 24) }
            })

            // Code input (EditText — triggers Quest system keyboard on tap)
            addView(android.widget.EditText(context).apply {
                pairingCodeInput = this
                hint = "000000"
                setHintTextColor(Color.argb(80, 200, 210, 230))
                setTextColor(Color.WHITE)
                textSize = 28f
                setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
                gravity = Gravity.CENTER
                letterSpacing = 0.3f
                inputType = android.text.InputType.TYPE_CLASS_NUMBER
                filters = arrayOf(android.text.InputFilter.LengthFilter(6))
                isFocusable = true
                isFocusableInTouchMode = true
                setBackgroundColor(Color.TRANSPARENT)
                setPadding(dp(context, 16), dp(context, 12), dp(context, 16), dp(context, 12))
                background = GradientDrawable().apply {
                    cornerRadius = dp(context, 10).toFloat()
                    setColor(Color.argb(50, 130, 198, 255))
                    setStroke(dp(context, 1), Color.argb(100, 130, 198, 255))
                }
                layoutParams = LinearLayout.LayoutParams(
                    dp(context, 260),
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply {
                    gravity = Gravity.CENTER_HORIZONTAL
                    bottomMargin = dp(context, 24)
                }
                // Auto-submit when 6 digits entered
                addTextChangedListener(object : android.text.TextWatcher {
                    override fun beforeTextChanged(s: CharSequence?, start: Int, count: Int, after: Int) {}
                    override fun onTextChanged(s: CharSequence?, start: Int, before: Int, count: Int) {}
                    override fun afterTextChanged(s: android.text.Editable?) {
                        if (s?.length == 6) {
                            performPairing()
                        }
                    }
                })
            })

            // Status / error text
            addView(TextView(context).apply {
                pairingStatusText = this
                text = ""
                setTextColor(Color.argb(255, 236, 87, 87))
                textSize = 12f
                gravity = Gravity.CENTER
                visibility = View.GONE
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(context, 16) }
            })

            // Pair button
            addView(TextView(context).apply {
                pairingButton = this
                text = "Pair Device"
                setTextColor(Color.argb(255, 10, 12, 22))
                textSize = 16f
                setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                gravity = Gravity.CENTER
                setPadding(dp(context, 32), dp(context, 14), dp(context, 32), dp(context, 14))
                background = GradientDrawable().apply {
                    cornerRadius = dp(context, 8).toFloat()
                    setColor(Color.argb(255, 75, 135, 230))
                }
                layoutParams = LinearLayout.LayoutParams(
                    dp(context, 200),
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { gravity = Gravity.CENTER_HORIZONTAL }
                setOnClickListener { performPairing() }
            })
        }
    }

    private fun performPairing() {
        val code = pairingCodeInput?.text?.toString()?.trim() ?: return
        if (code.length != 6) return
        pairingStatusText?.visibility = View.GONE

        // Cancel any previous pairing attempt to avoid duplicate flow collectors
        pairingJob?.cancel()
        pairingJob = activityScope.launch {
            try {
                pairingButton?.text = "Pairing..."
                pairingButton?.isEnabled = false

                mainViewModel.pair(code)

                // Watch for the ViewModel to flip to IDLE (meaning pairing succeeded)
                mainViewModel.currentScreen.collect { screen ->
                    if (screen == MainViewModel.Screen.IDLE) {
                        switchToPaired()
                        return@collect
                    }
                }
            } catch (_: Exception) {
                // Errors are surfaced via mainViewModel.pairingError
            }
        }

        // Watch for pairing errors (reuses the same activityScope — cancelled on next attempt or onDestroy)
        activityScope.launch {
            mainViewModel.pairingError.collect { error ->
                if (error != null) {
                    pairingStatusText?.text = error
                    pairingStatusText?.visibility = View.VISIBLE
                    pairingButton?.text = "Pair Device"
                    pairingButton?.isEnabled = true
                    pairingCodeInput?.setText("")
                }
            }
        }
    }

    // Handle ADB pairing: adb shell am start -n com.poetics.player.local/...UnifiedActivity -e pair_code "123456"
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("pair_code")?.let { code ->
            Log.i(TAG, "Received pair_code via intent: ${code.take(2)}****")
            if (code.length == 6 && currentScene == SceneState.PAIRING) {
                pairingCodeInput?.setText(code)
                performPairing()
            }
        }
    }

    // ═══════════════════════════════════════════════════════
    //  ADMIN PANEL (Native View in VR)
    // ═══════════════════════════════════════════════════════

    private fun createAdminPanel(context: Context): View {
        val panelPaddingH = dp(context, 24)
        val panelPaddingV = dp(context, 20)

        return LinearLayout(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.MATCH_PARENT,
            )
            orientation = LinearLayout.VERTICAL
            setPadding(panelPaddingH, panelPaddingV, panelPaddingH, panelPaddingV)
            background = GradientDrawable().apply {
                cornerRadius = dp(context, 14).toFloat()
                setColor(Color.argb(230, 16, 20, 36))
                setStroke(dp(context, 1), Color.argb(72, 130, 198, 255))
            }

            // Header row
            addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER_VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { bottomMargin = dp(context, 16) }

                addView(TextView(context).apply {
                    text = "Admin Panel"
                    setTextColor(Color.WHITE)
                    textSize = 18f
                    setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                })

                addView(TextView(context).apply {
                    text = "✕ Close"
                    setTextColor(Color.argb(180, 200, 210, 230))
                    textSize = 13f
                    setPadding(dp(context, 12), dp(context, 6), dp(context, 12), dp(context, 6))
                    background = GradientDrawable().apply {
                        cornerRadius = dp(context, 6).toFloat()
                        setColor(Color.argb(60, 100, 130, 180))
                    }
                    setOnClickListener { dismissAdminPanel() }
                })
            })

            // Diagnostics content (dynamically updated)
            val scrollView = android.widget.ScrollView(context).apply {
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    0,
                    1f,
                )
            }
            val contentLayout = LinearLayout(context).apply {
                orientation = LinearLayout.VERTICAL
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                )
            }

            val app = application as PoeticsApp
            val pm = app.playbackManager
            val ss = app.secureStorage

            // Device info
            addAdminSection(contentLayout, context, "Device Info")
            addAdminRow(contentLayout, context, "Model", android.os.Build.MODEL ?: "Unknown")
            addAdminRow(contentLayout, context, "Android", "API ${android.os.Build.VERSION.SDK_INT}")
            addAdminRow(contentLayout, context, "App Version", com.poetics.player.BuildConfig.VERSION_NAME)
            addAdminRow(contentLayout, context, "Device Owner", if (kioskManager.isDeviceOwner) "Yes ✓" else "No")

            addAdminDivider(contentLayout, context)

            // Connection status
            addAdminSection(contentLayout, context, "Connection")
            addAdminRow(contentLayout, context, "Realtime", lobbyConnectionStatus)
            val lastErr = HeartbeatService.lastHeartbeatError.value
            addAdminRow(contentLayout, context, "Heartbeat", if (lastErr == null) "OK ✓" else "Error: $lastErr")

            addAdminDivider(contentLayout, context)

            // Playback
            addAdminSection(contentLayout, context, "Playback")
            addAdminRow(contentLayout, context, "State", pm.playbackState.value.wireValue)
            addAdminRow(contentLayout, context, "Video", pm.currentVideoFileName.value ?: "None")

            addAdminDivider(contentLayout, context)

            // Actions
            addAdminSection(contentLayout, context, "Actions")

            // Stop playback button
            contentLayout.addView(LinearLayout(context).apply {
                orientation = LinearLayout.HORIZONTAL
                gravity = Gravity.CENTER
                layoutParams = LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT,
                ).apply { topMargin = dp(context, 12) }

                addView(TextView(context).apply {
                    text = "Stop Playback"
                    setTextColor(Color.argb(255, 10, 12, 22))
                    textSize = 13f
                    setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                    gravity = Gravity.CENTER
                    setPadding(dp(context, 20), dp(context, 10), dp(context, 20), dp(context, 10))
                    background = GradientDrawable().apply {
                        cornerRadius = dp(context, 6).toFloat()
                        setColor(Color.argb(255, 255, 196, 64))
                    }
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
                        marginEnd = dp(context, 8)
                    }
                    setOnClickListener {
                        pm.stop()
                        dismissAdminPanel()
                    }
                })

                addView(TextView(context).apply {
                    text = "Unpair"
                    setTextColor(Color.WHITE)
                    textSize = 13f
                    setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
                    gravity = Gravity.CENTER
                    setPadding(dp(context, 20), dp(context, 10), dp(context, 20), dp(context, 10))
                    background = GradientDrawable().apply {
                        cornerRadius = dp(context, 6).toFloat()
                        setColor(Color.argb(255, 236, 87, 87))
                    }
                    layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
                    setOnClickListener {
                        mainViewModel.handleUnpair()
                        dismissAdminPanel()
                        currentScene = SceneState.PAIRING
                        applySceneVisibility()
                    }
                })
            })

            scrollView.addView(contentLayout)
            addView(scrollView)
        }
    }

    private fun addAdminSection(parent: LinearLayout, context: Context, title: String) {
        parent.addView(TextView(context).apply {
            text = title
            setTextColor(Color.argb(255, 75, 135, 230))
            textSize = 13f
            setTypeface(Typeface.create("sans-serif", Typeface.BOLD))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(context, 6) }
        })
    }

    private fun addAdminRow(parent: LinearLayout, context: Context, label: String, value: String) {
        parent.addView(LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT,
            ).apply { bottomMargin = dp(context, 3) }

            addView(TextView(context).apply {
                text = label
                setTextColor(Color.argb(150, 200, 210, 230))
                textSize = 11f
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 0.4f)
            })
            addView(TextView(context).apply {
                text = value
                setTextColor(Color.WHITE)
                textSize = 11f
                setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL))
                gravity = Gravity.END
                layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 0.6f)
            })
        })
    }

    private fun addAdminDivider(parent: LinearLayout, context: Context) {
        parent.addView(View(context).apply {
            setBackgroundColor(Color.argb(40, 130, 198, 255))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(context, 1),
            ).apply {
                topMargin = dp(context, 10)
                bottomMargin = dp(context, 10)
            }
        })
    }

    // ═══════════════════════════════════════════════════════
    //  SUBTITLES (ported from ImmersivePlaybackActivity)
    // ═══════════════════════════════════════════════════════

    private fun updateSubtitleOverlay(cues: List<Cue>) {
        if (sidecarSubtitleCues.isNotEmpty()) return
        currentSubtitleText = cueText(cues)
        subtitleTextView?.let { applySubtitleText(it, currentSubtitleText) }
    }

    private fun updateSidecarSubtitleOverlay() {
        if (sidecarSubtitleCues.isEmpty()) return
        val player = exoPlayer ?: return
        val positionMs = player.currentPosition
        val text = sidecarSubtitleCues
            .asSequence()
            .filter { positionMs in it.startMs until it.endMs }
            .joinToString("\n") { it.text }
        if (text != currentSubtitleText) {
            currentSubtitleText = text
            subtitleTextView?.let { applySubtitleText(it, text) }
        }
    }

    private fun syncSelectedSidecarOverlay(tracks: Tracks) {
        val selectedSidecar = SubtitleTrackSelector.selectedSidecar(tracks, availableSidecars)
        if (selectedSidecar?.id == activeSidecarSubtitleId) return
        activeSidecarSubtitleId = selectedSidecar?.id
        sidecarSubtitleCues = selectedSidecar?.let { loadSidecarCues(it.file) } ?: emptyList()
        if (sidecarSubtitleCues.isEmpty()) currentSubtitleText = ""
    }

    private fun loadSidecarCues(file: File): List<TimedSubtitleCue> {
        if (!file.exists()) return emptyList()
        return runCatching { SidecarSubtitleParser.parse(file) }
            .onSuccess { Log.i(TAG, "Loaded ${it.size} sidecar cues from ${file.name}") }
            .onFailure { Log.e(TAG, "Failed to load sidecar cues", it) }
            .getOrDefault(emptyList())
    }

    private fun clearSubtitleOverlay() {
        currentSubtitleText = ""
        subtitleTextView?.let { applySubtitleText(it, "") }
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
            background = GradientDrawable().apply {
                cornerRadius = dp(context, 20).toFloat()
                setColor(Color.argb(SUBTITLE_BACKGROUND_ALPHA, 0, 0, 0))
            }
            visibility = View.GONE
            isAllCaps = false
        }
    }

    private fun cueText(cues: List<Cue>): String {
        return cues
            .asSequence()
            .mapNotNull { it.text?.toString()?.trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n")
    }

    // ═══════════════════════════════════════════════════════
    //  VIDEO FORMAT HELPERS (ported from ImmersivePlaybackActivity)
    // ═══════════════════════════════════════════════════════

    private fun shapeFor(format: VideoFormat): MediaPanelShapeOptions {
        return when (format.projection) {
            VideoProjection.FLAT -> QuadShapeOptions(width = FLAT_PANEL_WIDTH, height = FLAT_PANEL_HEIGHT)
            VideoProjection.EQUIRECT_180 -> Equirect180ShapeOptions(radius = SPHERE_RADIUS_M)
            VideoProjection.EQUIRECT_360 -> Equirect360ShapeOptions(radius = SPHERE_RADIUS_M)
            VideoProjection.EAC -> Equirect360ShapeOptions(radius = SPHERE_RADIUS_M)
            VideoProjection.FISHEYE -> Equirect180ShapeOptions(radius = SPHERE_RADIUS_M)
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

    private fun viewerSubtitlePose(): Pose {
        val viewerPose = scene.getViewerPose()
        val subtitlePosition = viewerPose.t +
            viewerPose.forward().normalize() * SUBTITLE_DISTANCE_M -
            viewerPose.up().normalize() * subtitleDownOffset()
        return Pose(subtitlePosition, viewerPose.q)
    }

    private fun subtitlePanelWidth(): Float = angularSizeToMeters(SUBTITLE_PANEL_WIDTH_DEGREES, SUBTITLE_DISTANCE_M)
    private fun subtitlePanelHeight(): Float = angularSizeToMeters(SUBTITLE_PANEL_HEIGHT_DEGREES, SUBTITLE_DISTANCE_M)
    private fun subtitleDownOffset(): Float = (SUBTITLE_DISTANCE_M * tan(degreesToRadians(SUBTITLE_VERTICAL_ANGLE_DEGREES))).toFloat()
    private fun angularSizeToMeters(degrees: Float, distance: Float): Float = (2.0 * distance * tan(degreesToRadians(degrees) / 2.0)).toFloat()
    private fun degreesToRadians(degrees: Float): Double = degrees * PI / 180.0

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

    // ═══════════════════════════════════════════════════════
    //  HELPERS
    // ═══════════════════════════════════════════════════════

    private fun startHeartbeatService() {
        val intent = Intent(this, HeartbeatService::class.java)
        startForegroundService(intent)
    }

    private fun wakeForPlaybackLaunch() {
        if (!HeartbeatService.screenOn) {
            Log.d(TAG, "Skipping wake — user put headset to sleep")
            return
        }
        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        if (powerManager.isInteractive) return

        @Suppress("DEPRECATION")
        val wakeLock = powerManager.newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
            "${packageName}:playback-launch",
        )
        runCatching {
            wakeLock.acquire(5_000L)
            Log.i(TAG, "Acquired wake lock for playback launch")
        }.onFailure { Log.w(TAG, "Failed to acquire wake lock", it) }
    }

    private fun dp(context: Context, value: Int): Int {
        return (value * context.resources.displayMetrics.density).toInt()
    }
}
