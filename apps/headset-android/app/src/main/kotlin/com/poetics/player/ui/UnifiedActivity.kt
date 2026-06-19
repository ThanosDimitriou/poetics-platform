package com.poetics.player.ui

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.Surface
import com.meta.spatial.core.Entity
import com.meta.spatial.core.Pose
import com.meta.spatial.core.Quaternion
import com.meta.spatial.core.SpatialFeature
import com.meta.spatial.core.Vector2
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.ReferenceSpace
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.AppSystemActivity
import com.meta.spatial.toolkit.MediaPanelRenderOptions
import com.meta.spatial.toolkit.MediaPanelSettings
import com.meta.spatial.toolkit.MeshCollision
import com.meta.spatial.toolkit.Panel
import com.meta.spatial.toolkit.PanelDimensions
import com.meta.spatial.toolkit.PanelRegistration
import com.meta.spatial.toolkit.PixelDisplayOptions
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.Transform
import com.meta.spatial.toolkit.UIPanelSettings
import com.meta.spatial.toolkit.VideoSurfacePanelRegistration
import com.meta.spatial.toolkit.ViewPanelRegistration
import com.meta.spatial.toolkit.Visible
import com.meta.spatial.vr.VRFeature
import com.poetics.player.PoeticsApp
import com.poetics.player.kiosk.KioskManager
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.CachedVideoFormatResolver
import com.poetics.player.playback.PlaybackState
import com.poetics.player.playback.PlaybackSurfaceProvider
import com.poetics.player.playback.VideoFormat
import com.poetics.player.playback.VideoFormatResolver
import com.poetics.player.service.HeartbeatService
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking

/**
 * Unified single-process activity replacing the previous 3-process architecture
 * (MainActivity + LobbyActivity + ImmersivePlaybackActivity).
 *
 * Extends [AppSystemActivity] (Meta Spatial SDK) and manages three scenes:
 *   - **Pairing**: 2D panel floating in VR for entering pair code
 *   - **Lobby**: Equirectangular environment + status panel (idle state)
 *   - **Playback**: 360°/180°/flat video sphere + subtitle overlay
 *
 * UI construction and business logic are delegated to extracted controllers:
 * - [PlaybackController] — ExoPlayer lifecycle, queue, position tracking
 * - [LobbyUiController] — lobby status panel + environment rendering
 * - [PairingPanelController] — pairing panel + flow
 * - [AdminPanelController] — admin diagnostics panel
 * - [SubtitleController] — subtitle overlay rendering
 * - [VrGeometry] — VR math and video format helpers
 */
class UnifiedActivity : AppSystemActivity(), PlaybackSurfaceProvider {

    companion object {
        const val TAG = "UnifiedActivity"

        // Panel IDs
        const val LOBBY_ENV_PANEL_ID = 2001
        const val STATUS_PANEL_ID = 2002
        const val PAIRING_PANEL_ID = 2003
        const val ADMIN_PANEL_ID = 2004
        const val VIDEO_PANEL_ID = 1001
        const val SUBTITLE_PANEL_ID = 1002

        // Pairing panel
        const val PAIRING_PANEL_WIDTH_M = 2.4f
        const val PAIRING_PANEL_HEIGHT_M = 1.5f
        const val PAIRING_PANEL_DISTANCE_M = 3.0f
        const val PAIRING_PANEL_RISE_M = 0.2f

        // Admin panel
        const val ADMIN_PANEL_WIDTH_M = 2.6f
        const val ADMIN_PANEL_HEIGHT_M = 1.8f

        // Lobby environment
        const val SPHERE_RADIUS_M = 300.0f
        const val TEXTURE_WIDTH = 3840
        const val TEXTURE_HEIGHT = 1920

        // Status panel
        const val STATUS_PANEL_WIDTH_M = 2.05f
        const val STATUS_PANEL_HEIGHT_M = 1.00f
        const val STATUS_PANEL_HEIGHT_WITH_HEADLINE_M = 1.32f
        const val STATUS_PANEL_DISTANCE_M = 5.70f
        const val STATUS_PANEL_RISE_M = 0.96f
        const val STATUS_UPDATE_INTERVAL_MS = 1000L

        // Video playback
        const val FLAT_PANEL_WIDTH = 4.0f
        const val FLAT_PANEL_HEIGHT = 2.25f
        const val FLAT_PANEL_DISTANCE = 3.0f  // +Z is forward
        const val FLAT_PANEL_HEIGHT_FROM_FLOOR = 1.4f

        // Subtitle overlay
        const val SUBTITLE_DISTANCE_M = 5.8f
        const val SUBTITLE_VERTICAL_ANGLE_DEGREES = 7.0f
        const val SUBTITLE_PANEL_WIDTH_DEGREES = 34.0f
        const val SUBTITLE_PANEL_HEIGHT_DEGREES = 7.4f
        const val SUBTITLE_TEXT_SIZE_SP = 17.0f
        const val SUBTITLE_BACKGROUND_ALPHA = 90

        // Surface sizes
        const val MONO_SPHERE_SURFACE_WIDTH = 3840
        const val MONO_SPHERE_SURFACE_HEIGHT = 1920
        const val STEREO_SPHERE_SURFACE_WIDTH = 1920
        const val STEREO_SPHERE_SURFACE_HEIGHT = 1920

        // Timing
        const val LIFECYCLE_PAUSE_GRACE_MS = 1_500L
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

    // ── Anchoring ───────────────────────────────────────────

    private var anchoredStatusPose: Pose? = null
    private var pairingPanelAnchored = false

    // ── Controllers ─────────────────────────────────────────

    private val handler = Handler(Looper.getMainLooper())
    val activityScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var kioskManager: KioskManager
    private val mainViewModel: MainViewModel by lazy { MainViewModel(application) }
    private val videoFormatResolver: VideoFormatResolver by lazy { CachedVideoFormatResolver.create(this) }

    private lateinit var subtitleController: SubtitleController
    private lateinit var playbackController: PlaybackController
    private lateinit var lobbyUiController: LobbyUiController
    private lateinit var pairingPanelController: PairingPanelController
    private lateinit var adminPanelController: AdminPanelController

    // ═══════════════════════════════════════════════════════
    //  SPATIAL SDK LIFECYCLE
    // ═══════════════════════════════════════════════════════

    override fun registerFeatures(): List<SpatialFeature> = listOf(VRFeature(this))

    override fun registerPanels(): List<PanelRegistration> {
        val panels = listOf(
            // Lobby environment sphere (equirectangular image)
            VideoSurfacePanelRegistration(
                LOBBY_ENV_PANEL_ID,
                surfaceConsumer = { _, surface -> lobbyUiController.drawLobbyEnvironment(surface) },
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
                { _, context -> lobbyUiController.createStatusPanel(context) },
                { UIPanelSettings() },
                { _, _, _ -> lobbyUiController.updateStatusPanel() },
            ),
            // Video surface (360°/180°/flat)
            VideoSurfacePanelRegistration(
                VIDEO_PANEL_ID,
                surfaceConsumer = { _, surface ->
                    Log.i(TAG, "Video surface ready")
                    playbackController.currentSurface = surface
                    if (currentScene == SceneState.PLAYBACK && playbackController.currentVideoFileName != null) {
                        playbackController.startPlaybackOnSurface(surface)
                    }
                },
                settingsCreator = {
                    MediaPanelSettings(
                        shape = VrGeometry.shapeFor(playbackController.currentVideoFormat, SPHERE_RADIUS_M),
                        display = VrGeometry.displayFor(playbackController.currentVideoFormat),
                        rendering = MediaPanelRenderOptions(
                            stereoMode = VrGeometry.stereoModeFor(playbackController.currentVideoFormat),
                            zIndex = if (playbackController.currentVideoFormat.projection == com.poetics.player.playback.VideoProjection.FLAT) 0 else -1,
                        ),
                    )
                },
            ),
            // Subtitle overlay panel
            ViewPanelRegistration(
                SUBTITLE_PANEL_ID,
                { _, context -> subtitleController.createSubtitleView(context) },
                { UIPanelSettings() },
                { view, _, _ ->
                    subtitleController.subtitleTextView = view as android.widget.TextView
                },
            ),
            // Pairing panel
            ViewPanelRegistration(
                PAIRING_PANEL_ID,
                { _, context -> pairingPanelController.createPairingPanel(context) },
                { UIPanelSettings() },
            ),
            // Admin panel
            ViewPanelRegistration(
                ADMIN_PANEL_ID,
                { _, context -> adminPanelController.createAdminPanel(context) },
                { UIPanelSettings() },
            ),
        )
        Log.i(TAG, "registerPanels() — registering ${panels.size} panels")
        return panels
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Initialize controllers before super.onCreate (which triggers registerPanels)
        kioskManager = KioskManager(this)
        subtitleController = SubtitleController()
        lobbyUiController = LobbyUiController(this)
        pairingPanelController = PairingPanelController(this, mainViewModel, activityScope)
        adminPanelController = AdminPanelController(this, mainViewModel, kioskManager, lobbyUiController)
        playbackController = PlaybackController(
            context = this,
            handler = handler,
            playbackManager = (application as PoeticsApp).playbackManager,
            videoFormatResolver = videoFormatResolver,
            subtitleController = subtitleController,
            onPlaybackFinished = { switchToLobby() },
            onError = { msg -> (application as PoeticsApp).playbackManager.reportError(msg) },
        )

        super.onCreate(savedInstanceState)
        Log.i(TAG, "onCreate — single-process unified activity")

        // Determine initial scene
        val app = application as PoeticsApp
        currentScene = if (runBlocking { app.secureStorage.hasToken() }) SceneState.LOBBY else SceneState.PAIRING

        // Watch playback state changes to switch scenes
        activityScope.launch {
            app.playbackManager.playbackState.collect { state ->
                when (state) {
                    PlaybackState.LOADING, PlaybackState.PLAYING, PlaybackState.PAUSED -> {
                        if (currentScene != SceneState.PLAYBACK) switchToPlayback()
                    }
                    PlaybackState.IDLE, PlaybackState.FINISHED -> {
                        if (currentScene == SceneState.PLAYBACK) switchToLobby()
                    }
                    PlaybackState.ERROR -> {
                        handler.postDelayed({ switchToLobby() }, 2000)
                    }
                }
            }
        }

        // Observe pod ID asynchronously (avoids runBlocking on main thread)
        activityScope.launch {
            mainViewModel.podId.collect { lobbyUiController.lobbyPodId = it }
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

        anchoredStatusPose = VrGeometry.viewerFacingPose(scene.getViewerPose(), STATUS_PANEL_DISTANCE_M, STATUS_PANEL_RISE_M)

        // Status panel
        statusPanelEntity = Entity.create(
            Panel(STATUS_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, lobbyUiController.currentStatusPanelHeightM())),
            Transform(anchoredStatusPose!!),
            Visible(currentScene == SceneState.LOBBY),
        )

        // Video panel (hidden initially)
        videoPanelEntity = Entity.create(
            Panel(VIDEO_PANEL_ID, MeshCollision.NoCollision),
            Transform(VrGeometry.poseFor(playbackController.currentVideoFormat)),
            Visible(false),
        )

        // Subtitle panel (hidden initially)
        subtitlePanelEntity = Entity.create(
            Panel(SUBTITLE_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(VrGeometry.subtitlePanelWidth(), VrGeometry.subtitlePanelHeight())),
            Transform(VrGeometry.viewerSubtitlePose(scene.getViewerPose())),
            Visible(false),
        )

        // Pairing panel — Z=+2 is forward (user-confirmed).
        // No rotation needed: panel's default face points -Z (toward user at origin).
        pairingPanelEntity = Entity.create(
            Panel(PAIRING_PANEL_ID, MeshCollision.LineTest),
            PanelDimensions(Vector2(PAIRING_PANEL_WIDTH_M, PAIRING_PANEL_HEIGHT_M)),
            Transform(Pose(Vector3(0f, 1.5f, 2f))),
            Visible(true),
        )
        Log.i(TAG, "Pairing panel created at (0, 1.5, +2) + 180° yaw")

        // Admin panel (hidden initially)
        adminPanelEntity = Entity.create(
            Panel(ADMIN_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(ADMIN_PANEL_WIDTH_M, ADMIN_PANEL_HEIGHT_M)),
            Transform(Pose(Vector3(0f, 1.6f, 2.0f))),  // +Z is forward
            Visible(false),
        )

        // Start heartbeat if paired
        if (currentScene != SceneState.PAIRING) startHeartbeatService()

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
        if (currentScene == SceneState.PLAYBACK) {
            subtitlePanelEntity?.setComponents(
                Transform(VrGeometry.viewerSubtitlePose(scene.getViewerPose())),
                Visible(true),
            )
            VrGeometry.suppressTrackedInputModels(videoPanelEntity)
        }
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(lifecyclePauseRunnable)
        if (playbackController.pausedByLifecycle && playbackController.exoPlayer != null) {
            Log.i(TAG, "onResume after lifecycle pause — closing so kiosk wake can relaunch from start")
            HeartbeatService.signalHeadsetWake(this)
            playbackController.stopPlayback()
            switchToLobby()
        }
        // Re-anchor pairing panel on resume so it faces the user when
        // they put the headset on (the initial anchor may have fired
        // while the headset was off and viewer pose was stale).
        if (currentScene == SceneState.PAIRING) {
            pairingPanelAnchored = false
        }
        HeartbeatService.signalAppVisible(this)
        HeartbeatService.onAppResume()
    }

    override fun onPause() {
        super.onPause()
        if (!isFinishing && playbackController.exoPlayer != null && currentScene == SceneState.PLAYBACK) {
            Log.i(TAG, "onPause — waiting briefly before treating as headset sleep")
            handler.removeCallbacks(lifecyclePauseRunnable)
            handler.postDelayed(lifecyclePauseRunnable, LIFECYCLE_PAUSE_GRACE_MS)
        }
    }

    override fun onDestroy() {
        val app = application as PoeticsApp
        if (app.playbackManager.surfaceProvider === this) {
            app.playbackManager.surfaceProvider = null
        }

        handler.removeCallbacks(statusUpdater)
        handler.removeCallbacks(lifecyclePauseRunnable)
        pairingPanelController.cancelPairing()
        playbackController.release()
        subtitleController.release()
        activityScope.cancel()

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

    fun switchToPairingFromAdmin() {
        currentScene = SceneState.PAIRING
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

        if (inLobby) {
            statusPanelEntity?.setComponents(
                PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, lobbyUiController.currentStatusPanelHeightM())),
                Transform(anchoredStatusPose ?: VrGeometry.viewerFacingPose(scene.getViewerPose(), STATUS_PANEL_DISTANCE_M, STATUS_PANEL_RISE_M)),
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

    fun dismissAdminPanel() {
        adminPanelVisible = false
        adminPanelEntity?.setComponents(Visible(false))
    }

    // ═══════════════════════════════════════════════════════
    //  PLAYBACK SURFACE PROVIDER
    // ═══════════════════════════════════════════════════════

    override fun startPlayback(
        videoFileName: String,
        experienceId: String,
        format: VideoFormat,
        subtitlePreferences: SubtitlePreferences,
        introVideoFileNames: List<String>,
    ) {
        Log.i(TAG, "startPlayback: $videoFileName format=$format")
        playbackController.currentVideoFormat = format
        playbackController.currentVideoFileName = videoFileName
        playbackController.currentExperienceId = experienceId
        playbackController.currentSubtitlePreferences = subtitlePreferences
        playbackController.playbackQueueRemaining = introVideoFileNames
        playbackController.pausedByLifecycle = false
        playbackController.terminalPositionHandled = false

        // Recreate the video entity so the panel registration's settingsCreator
        // picks up the current format (shape, stereo mode, zIndex).
        recreateVideoPanelEntity()

        switchToPlayback()
        wakeForPlaybackLaunch()

        // Don't call startPlaybackOnSurface here — the recreated entity
        // needs a new Surface. The surfaceConsumer callback in registerPanels()
        // will provide it and start playback automatically.
    }

    private fun recreateVideoPanelEntity() {
        videoPanelEntity?.destroy()
        videoPanelEntity = Entity.create(
            Panel(VIDEO_PANEL_ID, MeshCollision.NoCollision),
            Transform(VrGeometry.poseFor(playbackController.currentVideoFormat)),
            Visible(false),
        )
        Log.i(TAG, "Recreated video panel entity for format=${playbackController.currentVideoFormat}")
    }

    override fun stopPlayback() {
        playbackController.stopPlayback()
        switchToLobby()
    }

    override fun pausePlayback(): Boolean {
        return playbackController.pausePlayback()
    }

    // ═══════════════════════════════════════════════════════
    //  INTENT HANDLING
    // ═══════════════════════════════════════════════════════

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        intent.getStringExtra("pair_code")?.let { code ->
            if (currentScene == SceneState.PAIRING) {
                pairingPanelController.handlePairCodeIntent(code)
            }
        }
    }

    // ═══════════════════════════════════════════════════════
    //  STATUS UPDATER
    // ═══════════════════════════════════════════════════════

    private val statusUpdater = object : Runnable {
        override fun run() {
            val app = application as PoeticsApp
            lobbyUiController.updateLobbyData(app.realtimeManager.connectionState.value)
            lobbyUiController.updateStatusPanel()

            // Update status panel entity dimensions/pose
            statusPanelEntity?.setComponents(
                PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, lobbyUiController.currentStatusPanelHeightM())),
                Transform(anchoredStatusPose ?: VrGeometry.viewerFacingPose(scene.getViewerPose(), STATUS_PANEL_DISTANCE_M, STATUS_PANEL_RISE_M)),
                Visible(currentScene == SceneState.LOBBY),
            )

            // Pairing panel is placed at a fixed world-space position.
            // No dynamic anchoring needed.

            handler.postDelayed(this, STATUS_UPDATE_INTERVAL_MS)
        }
    }

    // ═══════════════════════════════════════════════════════
    //  LIFECYCLE PAUSE
    // ═══════════════════════════════════════════════════════

    private val lifecyclePauseRunnable = Runnable {
        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isInteractive = powerManager?.isInteractive != false
        if (!isFinishing && playbackController.exoPlayer != null && !isInteractive) {
            Log.i(TAG, "Lifecycle pause persisted — pausing playback, signaling headset sleep")
            playbackController.exoPlayer?.pause()
            playbackController.pausedByLifecycle = true
            playbackController.updatePlaybackManagerState()
            HeartbeatService.signalHeadsetSleep(this)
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
}
