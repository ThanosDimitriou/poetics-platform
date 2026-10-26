package com.poetics.player.ui

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.util.Log
import android.view.Surface
import android.widget.TextView
import com.meta.spatial.core.Entity
import com.meta.spatial.core.Pose
import com.meta.spatial.core.SpatialFeature
import com.meta.spatial.core.Vector2
import com.meta.spatial.core.Vector3
import com.meta.spatial.runtime.ReferenceSpace
import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.AppSystemActivity
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.MediaPanelRenderOptions
import com.meta.spatial.toolkit.MediaPanelSettings
import com.meta.spatial.toolkit.MeshCollision
import com.meta.spatial.toolkit.Panel
import com.meta.spatial.toolkit.PanelDimensions
import com.meta.spatial.toolkit.PanelRegistration
import com.meta.spatial.toolkit.PixelDisplayOptions
import com.meta.spatial.toolkit.Transform
import com.meta.spatial.toolkit.UIPanelSettings
import com.meta.spatial.toolkit.VideoSurfacePanelRegistration
import com.meta.spatial.toolkit.ViewPanelRegistration
import com.meta.spatial.toolkit.Visible
import com.meta.spatial.vr.VRFeature
import com.poetics.player.BuildConfig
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

/**
 * Single-process VR activity that hosts pairing, the idle lobby and immersive playback
 * in one Spatial SDK scene. It is an alternative front end to the legacy trio
 * (MainActivity + LobbyActivity + ImmersivePlaybackActivity), which remain registered
 * and untouched; whichever activity is launched owns the UI.
 *
 * Scenes:
 *   - **PAIRING**: floating 2D panel for the dashboard pair code
 *   - **LOBBY**: equirectangular environment + status panel (idle)
 *   - **PLAYBACK**: 360°/180°/flat video panel + subtitle overlay
 *
 * Playback integration: the activity registers itself as [PlaybackSurfaceProvider] on the
 * ViewModel-owned [com.poetics.player.playback.PlaybackManager] in `onCreate`, so launch
 * commands are routed in-process from the first heartbeat. Requests that arrive before the
 * scene is ready are parked in [pendingVideoFormat] and honoured in [onSceneReady]. A video
 * panel entity is (re)created for every item whose format differs, and playback only starts
 * once the SDK has registered that entity's [Surface] ([onVideoSurfaceRegistered]) — stale
 * surfaces from destroyed entities are ignored by entity id.
 */
class UnifiedActivity : AppSystemActivity(), PlaybackSurfaceProvider, VideoSurfaceHost {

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
        const val PAIRING_PANEL_DISTANCE_M = 2.0f
        const val PAIRING_PANEL_RISE_M = -0.1f

        // Admin panel
        const val ADMIN_PANEL_WIDTH_M = 2.6f
        const val ADMIN_PANEL_HEIGHT_M = 1.8f
        const val ADMIN_PANEL_DISTANCE_M = 2.0f
        const val ADMIN_PANEL_RISE_M = 0.0f

        // Lobby environment
        const val SPHERE_RADIUS_M = 300.0f
        const val TEXTURE_WIDTH = 3840
        const val TEXTURE_HEIGHT = 1920

        // Status panel
        const val STATUS_PANEL_WIDTH_M = 2.05f
        const val STATUS_PANEL_HEIGHT_M = 1.00f
        const val STATUS_PANEL_HEIGHT_WITH_HEADLINE_M = 1.32f
        const val STATUS_PANEL_DISTANCE_M = 5.70f
        const val STATUS_PANEL_RISE_M = -0.64f
        const val STATUS_UPDATE_INTERVAL_MS = 1000L

        // Video playback
        const val FLAT_PANEL_WIDTH = 4.0f
        const val FLAT_PANEL_HEIGHT = 2.25f
        const val FLAT_PANEL_DISTANCE = 3.0f
        const val FLAT_PANEL_RISE_M = 0.0f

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
        const val ERROR_RETURN_TO_LOBBY_MS = 2_000L
        const val SURFACE_REGISTRATION_TIMEOUT_MS = 4_000L
        const val SURFACE_REGISTRATION_MAX_RETRIES = 1

        /** Yaw drift (degrees) before the lobby/pairing panels are re-anchored to the viewer. */
        const val REANCHOR_YAW_TOLERANCE_DEGREES = 60f
    }

    // ── Scene state ─────────────────────────────────────────

    enum class SceneState { PAIRING, LOBBY, PLAYBACK }

    @Volatile
    private var currentScene = SceneState.PAIRING

    @Volatile
    private var sceneReady = false

    // ── Entities ────────────────────────────────────────────

    private var lobbyEnvEntity: Entity? = null
    private var statusPanelEntity: Entity? = null
    private var pairingPanelEntity: Entity? = null
    private var adminPanelEntity: Entity? = null
    private var videoPanelEntity: Entity? = null
    private var subtitlePanelEntity: Entity? = null

    /** Format the current [videoPanelEntity] was created for (drives settingsCreator). */
    private var videoPanelFormat: VideoFormat = VideoFormat.FLAT_2D

    /** Surface request received before [onSceneReady]; honoured once the scene exists. */
    private var pendingVideoFormat: VideoFormat? = null
    private var surfaceRetryCount = 0

    // ── Admin panel state ───────────────────────────────────

    @Volatile
    private var adminPanelVisible = false

    // ── Anchoring ───────────────────────────────────────────

    private var anchoredUiPose: Pose? = null
    private var reanchorRequested = true

    // ── Controllers ─────────────────────────────────────────

    private val handler = Handler(Looper.getMainLooper())
    private val activityScope = CoroutineScope(SupervisorJob() + Dispatchers.Main)
    private lateinit var kioskManager: KioskManager
    private lateinit var mainViewModel: MainViewModel
    private val videoFormatResolver: VideoFormatResolver by lazy { CachedVideoFormatResolver.create(this) }

    private lateinit var subtitleController: SubtitleController
    private lateinit var playbackController: PlaybackController
    private lateinit var lobbyUiController: LobbyUiController
    private lateinit var pairingPanelController: PairingPanelController
    private lateinit var adminPanelController: AdminPanelController

    private var frontActivityClaimed = false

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
            // Video surface (360°/180°/flat) — settings come from the format the entity was created for
            VideoSurfacePanelRegistration(
                VIDEO_PANEL_ID,
                surfaceConsumer = { entity, surface -> onVideoSurfaceRegistered(entity, surface) },
                settingsCreator = {
                    val format = videoPanelFormat
                    MediaPanelSettings(
                        shape = VrGeometry.shapeFor(format, SPHERE_RADIUS_M),
                        display = VrGeometry.displayFor(format),
                        rendering = MediaPanelRenderOptions(
                            stereoMode = VrGeometry.stereoModeFor(format),
                            zIndex = VrGeometry.videoZIndexFor(format),
                        ),
                    )
                },
            ),
            // Subtitle overlay panel
            ViewPanelRegistration(
                SUBTITLE_PANEL_ID,
                { _, context -> subtitleController.createSubtitleView(context) },
                { UIPanelSettings() },
                { view, _, _ -> (view as? TextView)?.let(subtitleController::attachView) },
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
                { _, _, _ -> adminPanelController.refresh() },
            ),
        )
        Log.i(TAG, "registerPanels() — registering ${panels.size} panels")
        return panels
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        // Controllers must exist before super.onCreate(), which triggers registerPanels().
        kioskManager = KioskManager(this)
        mainViewModel = MainViewModel(application)
        subtitleController = SubtitleController()
        lobbyUiController = LobbyUiController(this)
        pairingPanelController = PairingPanelController(mainViewModel, activityScope)
        adminPanelController = AdminPanelController(this, mainViewModel, kioskManager, lobbyUiController)
        playbackController = PlaybackController(
            context = this,
            handler = handler,
            playbackManager = mainViewModel.playbackManager,
            videoFormatResolver = videoFormatResolver,
            subtitleController = subtitleController,
            surfaceHost = this,
            onPlaybackFinished = { switchToLobby() },
            onError = { message -> mainViewModel.playbackManager.reportError(message) },
        )

        super.onCreate(savedInstanceState)
        Log.i(TAG, "onCreate — single-process unified activity")

        // Share the ViewModel-owned managers with the heartbeat service (as MainActivity does)
        // and claim the "front activity" slot so wake/unpair bring *this* activity forward.
        HeartbeatService.playbackManager = mainViewModel.playbackManager
        HeartbeatService.apiService = mainViewModel.apiService
        HeartbeatService.commandExecutor = mainViewModel.commandExecutor
        HeartbeatService.secureStorage = mainViewModel.secureStorage
        HeartbeatService.realtimeManager = mainViewModel.realtimeManager
        HeartbeatService.frontActivityClassName = UnifiedActivity::class.java.name
        frontActivityClaimed = true

        // Route playback through this activity from the very first command, even before the
        // scene exists — requestVideoSurface() parks the request until onSceneReady().
        mainViewModel.playbackManager.surfaceProvider = this

        currentScene = if (probeInitiallyPaired()) SceneState.LOBBY else SceneState.PAIRING
        pairingPanelController.start()
        observeViewModel()
        processIncomingIntent(intent)
    }

    override fun onSceneReady() {
        super.onSceneReady()
        Log.i(TAG, "onSceneReady — configuring VR environment")

        scene.setReferenceSpace(ReferenceSpace.LOCAL_FLOOR)
        scene.setLightingEnvironment(
            ambientColor = Vector3(1.0f),
            sunColor = Vector3(0f, 0f, 0f),
            sunDirection = -Vector3(1.0f, 3.0f, -2.0f),
        )

        val viewerPose = scene.getViewerPose()
        anchoredUiPose = viewerPose
        reanchorRequested = false

        // Lobby environment (always present as backdrop behind lobby/pairing)
        lobbyEnvEntity = Entity.create(
            Panel(LOBBY_ENV_PANEL_ID, MeshCollision.NoCollision),
            Transform(VrGeometry.spherePose(viewerPose)),
            Visible(currentScene != SceneState.PLAYBACK),
        )

        // Status panel — long-press opens the admin panel, so it needs collision.
        statusPanelEntity = Entity.create(
            Panel(STATUS_PANEL_ID, MeshCollision.LineTest),
            PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, lobbyUiController.currentStatusPanelHeightM())),
            Transform(VrGeometry.viewerFacingPose(viewerPose, STATUS_PANEL_DISTANCE_M, STATUS_PANEL_RISE_M)),
            Visible(currentScene == SceneState.LOBBY),
        )

        // Subtitle panel (hidden until playback)
        subtitlePanelEntity = Entity.create(
            Panel(SUBTITLE_PANEL_ID, MeshCollision.NoCollision),
            PanelDimensions(Vector2(VrGeometry.subtitlePanelWidth(), VrGeometry.subtitlePanelHeight())),
            Transform(VrGeometry.viewerSubtitlePose(viewerPose)),
            Visible(false),
        )

        // Pairing panel — interactive, so it needs collision for the controller/hand ray.
        pairingPanelEntity = Entity.create(
            Panel(PAIRING_PANEL_ID, MeshCollision.LineTest),
            PanelDimensions(Vector2(PAIRING_PANEL_WIDTH_M, PAIRING_PANEL_HEIGHT_M)),
            Transform(VrGeometry.viewerFacingPose(viewerPose, PAIRING_PANEL_DISTANCE_M, PAIRING_PANEL_RISE_M)),
            Visible(currentScene == SceneState.PAIRING),
        )

        // Admin panel (hidden initially)
        adminPanelEntity = Entity.create(
            Panel(ADMIN_PANEL_ID, MeshCollision.LineTest),
            PanelDimensions(Vector2(ADMIN_PANEL_WIDTH_M, ADMIN_PANEL_HEIGHT_M)),
            Transform(VrGeometry.viewerFacingPose(viewerPose, ADMIN_PANEL_DISTANCE_M, ADMIN_PANEL_RISE_M)),
            Visible(false),
        )

        sceneReady = true

        // Honour a playback request that arrived before the scene existed; otherwise create
        // a hidden default panel so the registration is exercised early.
        val initialFormat = pendingVideoFormat ?: VideoFormat.FLAT_2D
        pendingVideoFormat = null
        recreateVideoPanelEntity(initialFormat)

        if (currentScene != SceneState.PAIRING) startHeartbeatService()
        handler.removeCallbacks(statusUpdater)
        handler.post(statusUpdater)

        applySceneVisibility()
        Log.i(TAG, "Scene ready — initial state: $currentScene pendingPlayback=${playbackController.awaitingSurface}")
    }

    override fun onSceneTick() {
        super.onSceneTick()
        if (currentScene == SceneState.PLAYBACK) {
            subtitlePanelEntity?.setComponents(
                Transform(VrGeometry.viewerSubtitlePose(scene.getViewerPose())),
                Visible(true),
            )
            VrGeometry.suppressTrackedInputModels(videoPanelEntity)
        } else if (reanchorRequested && sceneReady) {
            reanchorUiPanelsIfNeeded()
        }
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(lifecyclePauseRunnable)
        if (playbackController.pausedByLifecycle && playbackController.hasActiveItem) {
            Log.i(TAG, "onResume after lifecycle pause — stopping so kiosk wake can relaunch from start")
            HeartbeatService.signalHeadsetWake(this)
            mainViewModel.playbackManager.stop()
        }
        // The headset may have been put on facing a different direction than when the
        // panels were anchored; re-anchor on the next tick with a live viewer pose.
        reanchorRequested = true
        HeartbeatService.onAppResume()
    }

    override fun onPause() {
        super.onPause()
        if (!isFinishing && currentScene == SceneState.PLAYBACK && playbackController.hasActiveItem) {
            Log.i(TAG, "onPause — waiting briefly before treating as headset sleep")
            handler.removeCallbacks(lifecyclePauseRunnable)
            handler.postDelayed(lifecyclePauseRunnable, LIFECYCLE_PAUSE_GRACE_MS)
        } else if (!isFinishing) {
            HeartbeatService.onAppPause()
        }
    }

    override fun onDestroy() {
        val playbackManager = mainViewModel.playbackManager
        if (playbackManager.surfaceProvider === this) {
            playbackManager.surfaceProvider = null
        }
        if (frontActivityClaimed && HeartbeatService.frontActivityClassName == UnifiedActivity::class.java.name) {
            HeartbeatService.frontActivityClassName = "com.poetics.player.ui.MainActivity"
        }

        handler.removeCallbacks(statusUpdater)
        handler.removeCallbacks(lifecyclePauseRunnable)
        handler.removeCallbacks(surfaceTimeoutRunnable)
        pairingPanelController.cancelPairing()
        playbackController.release()
        subtitleController.release()
        activityScope.cancel()
        sceneReady = false
        // AppSystemActivity is not a ViewModelStoreOwner, so onCleared() never fires on its own.
        mainViewModel.closeForHostDestroy()

        super.onDestroy()
    }

    // ═══════════════════════════════════════════════════════
    //  VIEWMODEL OBSERVATION
    // ═══════════════════════════════════════════════════════

    private fun observeViewModel() {
        val playbackManager = mainViewModel.playbackManager

        // Playback state drives the PLAYBACK ↔ LOBBY scenes (e.g. heartbeat-driven stop()).
        activityScope.launch {
            playbackManager.playbackState.collect { state ->
                when (state) {
                    PlaybackState.LOADING, PlaybackState.PLAYING, PlaybackState.PAUSED -> {
                        if (currentScene != SceneState.PLAYBACK && playbackManager.isUsingSurfaceProvider) switchToPlayback()
                    }
                    PlaybackState.IDLE, PlaybackState.FINISHED -> {
                        if (currentScene == SceneState.PLAYBACK && !playbackController.hasActiveItem) switchToLobby()
                    }
                    PlaybackState.ERROR -> {
                        handler.postDelayed({ if (currentScene == SceneState.PLAYBACK) switchToLobby() }, ERROR_RETURN_TO_LOBBY_MS)
                    }
                }
            }
        }

        // Pairing / unpairing flips between the PAIRING and LOBBY scenes.
        activityScope.launch {
            mainViewModel.currentScreen.collect { screen ->
                when (screen) {
                    MainViewModel.Screen.PAIRING -> if (currentScene != SceneState.PAIRING) switchToPairing()
                    MainViewModel.Screen.IDLE -> if (currentScene == SceneState.PAIRING) switchToPaired()
                    MainViewModel.Screen.PLAYBACK -> Unit // handled by the playback state collector
                }
            }
        }

        activityScope.launch {
            mainViewModel.podId.collect { podId ->
                lobbyUiController.lobbyPodId = podId
                lobbyUiController.updateStatusPanel()
            }
        }
    }

    /**
     * Synchronous, non-blocking read of the ViewModel's navigation state. The ViewModel's
     * init block probes SecureStorage on Dispatchers.IO and flips [MainViewModel.currentScreen]
     * to IDLE when a token exists; if that has not completed yet we start in PAIRING and
     * [observeViewModel] switches to LOBBY as soon as the emission arrives. Never block the
     * main thread here (the previous runBlocking stalled onCreate on slow Keystore access).
     */
    private fun probeInitiallyPaired(): Boolean =
        mainViewModel.currentScreen.value != MainViewModel.Screen.PAIRING

    // ═══════════════════════════════════════════════════════
    //  SCENE SWITCHING
    // ═══════════════════════════════════════════════════════

    private fun switchToLobby() {
        if (currentScene == SceneState.LOBBY) return
        Log.i(TAG, "Switching to LOBBY scene")
        currentScene = SceneState.LOBBY
        reanchorRequested = true
        kioskManager.exitLockTask(this)
        applySceneVisibility()
    }

    private fun switchToPlayback() {
        if (currentScene == SceneState.PLAYBACK) return
        Log.i(TAG, "Switching to PLAYBACK scene")
        currentScene = SceneState.PLAYBACK
        kioskManager.enterLockTask(this)
        applySceneVisibility()
    }

    private fun switchToPairing() {
        Log.i(TAG, "Switching to PAIRING scene")
        currentScene = SceneState.PAIRING
        adminPanelVisible = false
        reanchorRequested = true
        kioskManager.exitLockTask(this)
        applySceneVisibility()
    }

    fun switchToPaired() {
        if (currentScene != SceneState.PAIRING) return
        Log.i(TAG, "Pairing complete — switching to LOBBY scene")
        currentScene = SceneState.LOBBY
        reanchorRequested = true
        startHeartbeatService()
        applySceneVisibility()
    }

    private fun applySceneVisibility() {
        if (!sceneReady) return
        val inPlayback = currentScene == SceneState.PLAYBACK
        val inPairing = currentScene == SceneState.PAIRING
        val inLobby = currentScene == SceneState.LOBBY

        lobbyEnvEntity?.setComponents(Visible(!inPlayback))
        statusPanelEntity?.setComponents(
            PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, lobbyUiController.currentStatusPanelHeightM())),
            Visible(inLobby),
        )
        pairingPanelEntity?.setComponents(Visible(inPairing))
        adminPanelEntity?.setComponents(Visible(adminPanelVisible && !inPlayback))
        videoPanelEntity?.setComponents(Visible(inPlayback))
        subtitlePanelEntity?.setComponents(Visible(inPlayback))
    }

    /** Re-anchor lobby/pairing/admin panels in front of the viewer once their heading has settled. */
    private fun reanchorUiPanelsIfNeeded() {
        val viewerPose = scene.getViewerPose()
        if (!VrGeometry.isPlausibleEyeHeight(viewerPose.t.y)) return // headset not tracked yet
        val previous = anchoredUiPose
        val yawNow = VrGeometry.extractYawDegrees(viewerPose.q)
        if (previous != null && VrGeometry.headingsWithin(yawNow, VrGeometry.extractYawDegrees(previous.q), REANCHOR_YAW_TOLERANCE_DEGREES)) {
            reanchorRequested = false
            return
        }
        Log.i(TAG, "Re-anchoring UI panels to viewer heading ${"%.0f".format(yawNow)}°")
        anchoredUiPose = viewerPose
        reanchorRequested = false
        lobbyEnvEntity?.setComponents(Transform(VrGeometry.spherePose(viewerPose)))
        statusPanelEntity?.setComponents(
            Transform(VrGeometry.viewerFacingPose(viewerPose, STATUS_PANEL_DISTANCE_M, STATUS_PANEL_RISE_M)),
        )
        pairingPanelEntity?.setComponents(
            Transform(VrGeometry.viewerFacingPose(viewerPose, PAIRING_PANEL_DISTANCE_M, PAIRING_PANEL_RISE_M)),
        )
        adminPanelEntity?.setComponents(
            Transform(VrGeometry.viewerFacingPose(viewerPose, ADMIN_PANEL_DISTANCE_M, ADMIN_PANEL_RISE_M)),
        )
    }

    /** Toggle the admin panel overlay (long-press on the lobby status card). */
    fun toggleAdminPanel() {
        if (currentScene == SceneState.PLAYBACK) return
        adminPanelVisible = !adminPanelVisible
        Log.i(TAG, "Admin panel toggled: visible=$adminPanelVisible")
        if (adminPanelVisible) {
            adminPanelController.refresh()
            adminPanelEntity?.setComponents(
                Transform(VrGeometry.viewerFacingPose(scene.getViewerPose(), ADMIN_PANEL_DISTANCE_M, ADMIN_PANEL_RISE_M)),
            )
        }
        adminPanelEntity?.setComponents(Visible(adminPanelVisible))
    }

    fun dismissAdminPanel() {
        adminPanelVisible = false
        adminPanelEntity?.setComponents(Visible(false))
    }

    // ═══════════════════════════════════════════════════════
    //  PLAYBACK SURFACE PROVIDER (PlaybackManager → activity)
    // ═══════════════════════════════════════════════════════

    override fun startPlayback(
        videoFileName: String,
        experienceId: String,
        format: VideoFormat,
        subtitlePreferences: SubtitlePreferences,
        introVideoFileNames: List<String>,
    ) {
        Log.i(TAG, "startPlayback: $videoFileName format=$format queue=$introVideoFileNames")
        surfaceRetryCount = 0
        switchToPlayback()
        wakeForPlaybackLaunch()
        // Playback itself starts in onVideoSurfaceRegistered() once the panel's surface exists.
        playbackController.beginPlayback(videoFileName, experienceId, format, subtitlePreferences, introVideoFileNames)
    }

    override fun stopPlayback() {
        handler.removeCallbacks(surfaceTimeoutRunnable)
        pendingVideoFormat = null
        playbackController.stopPlayback()
        switchToLobby()
    }

    override fun pausePlayback(): Boolean = playbackController.pausePlayback()

    override fun resumePlayback(): Boolean = playbackController.resumePlayback()

    // ═══════════════════════════════════════════════════════
    //  VIDEO SURFACE HOST (PlaybackController → activity)
    // ═══════════════════════════════════════════════════════

    override fun requestVideoSurface(format: VideoFormat) {
        if (!sceneReady) {
            Log.i(TAG, "requestVideoSurface($format) before scene ready — deferring")
            pendingVideoFormat = format
            return
        }
        recreateVideoPanelEntity(format)
    }

    /**
     * Destroy and recreate the video panel entity so the SDK re-runs the registration's
     * settingsCreator (shape / stereo / zIndex) for [format] and hands us a fresh surface.
     * The decoder is detached from the old surface first so it is never written to after
     * the compositor releases it.
     */
    private fun recreateVideoPanelEntity(format: VideoFormat) {
        handler.removeCallbacks(surfaceTimeoutRunnable)
        playbackController.onSurfaceLost()
        videoPanelEntity?.let { stale ->
            runCatching { stale.destroy() }
                .onFailure { Log.w(TAG, "Failed to destroy stale video panel entity", it) }
        }
        videoPanelFormat = format
        val entity = Entity.create(
            Panel(VIDEO_PANEL_ID, MeshCollision.NoCollision),
            Transform(VrGeometry.poseFor(format, scene.getViewerPose())),
            Visible(currentScene == SceneState.PLAYBACK),
        )
        videoPanelEntity = entity
        Log.i(TAG, "Created video panel entity id=${entity.id} for format=$format awaitingSurface=${playbackController.awaitingSurface}")
        if (playbackController.awaitingSurface) {
            handler.postDelayed(surfaceTimeoutRunnable, SURFACE_REGISTRATION_TIMEOUT_MS)
        }
    }

    private fun onVideoSurfaceRegistered(entity: Entity, surface: Surface) {
        var current = videoPanelEntity
        if (current == null) {
            // The SDK may invoke surfaceConsumer synchronously inside Entity.create(), before
            // recreateVideoPanelEntity() has stored the handle — adopt it rather than drop it.
            Log.i(TAG, "Surface registered during Entity.create for id=${entity.id} — adopting entity")
            videoPanelEntity = entity
            current = entity
        } else if (entity.id != current.id) {
            Log.w(TAG, "Ignoring surface for stale video panel entity id=${entity.id} (current=${current.id})")
            return
        }
        Log.i(TAG, "Video surface registered for entity id=${entity.id} format=$videoPanelFormat")
        handler.removeCallbacks(surfaceTimeoutRunnable)
        surfaceRetryCount = 0
        // Re-centre the sphere on the viewer at the moment playback becomes visible.
        if (sceneReady) current.setComponents(Transform(VrGeometry.poseFor(videoPanelFormat, scene.getViewerPose())))
        playbackController.onSurfaceReady(surface)
    }

    private val surfaceTimeoutRunnable = Runnable {
        if (!playbackController.awaitingSurface) return@Runnable
        if (surfaceRetryCount < SURFACE_REGISTRATION_MAX_RETRIES) {
            surfaceRetryCount++
            Log.w(TAG, "Video surface not registered within ${SURFACE_REGISTRATION_TIMEOUT_MS}ms — recreating panel (retry $surfaceRetryCount)")
            recreateVideoPanelEntity(playbackController.currentVideoFormat)
        } else {
            Log.e(TAG, "Video surface never registered — aborting playback")
            mainViewModel.playbackManager.reportError("Video surface not available")
            playbackController.stopPlayback()
            switchToLobby()
        }
    }

    // ═══════════════════════════════════════════════════════
    //  INTENT HANDLING
    // ═══════════════════════════════════════════════════════

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        processIncomingIntent(intent)
    }

    private fun processIncomingIntent(targetIntent: Intent?) {
        if (targetIntent == null) return
        targetIntent.getStringExtra("pair_code")?.let { code ->
            if (currentScene == SceneState.PAIRING) pairingPanelController.handlePairCodeIntent(code)
            targetIntent.removeExtra("pair_code")
        }
        if (!BuildConfig.ALLOW_ADB_PROVISIONING) return
        // Debug builds: `adb shell am start -n <pkg>/.ui.UnifiedActivity --es test_video "x_360.mp4"`
        targetIntent.getStringExtra("test_video")?.let { fileName ->
            val intros = targetIntent.getStringArrayExtra("test_intro_videos")?.toList().orEmpty()
            mainViewModel.debugTestPlay(fileName, intros)
            targetIntent.removeExtra("test_video")
            targetIntent.removeExtra("test_intro_videos")
        }
    }

    // ═══════════════════════════════════════════════════════
    //  STATUS UPDATER
    // ═══════════════════════════════════════════════════════

    private val statusUpdater = object : Runnable {
        override fun run() {
            lobbyUiController.updateLobbyData(mainViewModel.realtimeManager.connectionState.value)
            lobbyUiController.updateStatusPanel()
            if (currentScene == SceneState.LOBBY) {
                statusPanelEntity?.setComponents(
                    PanelDimensions(Vector2(STATUS_PANEL_WIDTH_M, lobbyUiController.currentStatusPanelHeightM())),
                    Visible(true),
                )
            }
            if (adminPanelVisible) adminPanelController.refresh()
            handler.postDelayed(this, STATUS_UPDATE_INTERVAL_MS)
        }
    }

    // ═══════════════════════════════════════════════════════
    //  LIFECYCLE PAUSE
    // ═══════════════════════════════════════════════════════

    private val lifecyclePauseRunnable = Runnable {
        val powerManager = getSystemService(Context.POWER_SERVICE) as? PowerManager
        val isInteractive = powerManager?.isInteractive != false
        if (!isFinishing && playbackController.hasActiveItem && !isInteractive) {
            Log.i(TAG, "Lifecycle pause persisted — pausing playback, signaling headset sleep")
            playbackController.pauseForLifecycle()
            HeartbeatService.signalHeadsetSleep(this)
        } else if (!isFinishing && playbackController.hasActiveItem) {
            Log.i(TAG, "Lifecycle pause persisted while device is still interactive — keeping playback running")
        }
    }

    // ═══════════════════════════════════════════════════════
    //  HELPERS
    // ═══════════════════════════════════════════════════════

    private fun startHeartbeatService() {
        runCatching { startForegroundService(Intent(this, HeartbeatService::class.java)) }
            .onFailure { Log.w(TAG, "Failed to start heartbeat service", it) }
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
