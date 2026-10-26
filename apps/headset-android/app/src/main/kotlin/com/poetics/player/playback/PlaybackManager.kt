package com.poetics.player.playback

import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.os.PowerManager
import android.util.Log
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.exoplayer.ExoPlayer
import com.poetics.player.Constants
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.realtime.PlaybackStateSource
import com.poetics.player.service.HeartbeatService
import java.io.File
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Manages ExoPlayer lifecycle and exposes playback state as Kotlin Flows.
 *
 * Core rules from the spec:
 *   - Play video files directly from VIDEO_DIR (no copying to temp/app-private).
 *   - Fullscreen, non-looping.
 *   - If another experience is playing when a new launch arrives, stop it first.
 *   - On natural end → "finished" for one heartbeat tick → "idle".
 *   - Apply per-pod subtitle preferences from launch and kiosk payloads.
 */
class PlaybackManager(
    context: Context,
    private val videoDir: File = File(Constants.VIDEO_DIR),
    private val videoFormatResolver: VideoFormatResolver = CachedVideoFormatResolver.create(context),
) : PlaybackStateSource {

    private val appContext = context.applicationContext

    private var player: ExoPlayer? = null

    // ── Observable state ────────────────────────────────────

    private val _playbackState = MutableStateFlow(PlaybackState.IDLE)
    override val playbackState: StateFlow<PlaybackState> = _playbackState.asStateFlow()

    private val _positionSeconds = MutableStateFlow(0)
    override val positionSeconds: StateFlow<Int> = _positionSeconds.asStateFlow()

    private val _durationSeconds = MutableStateFlow(0)
    override val durationSeconds: StateFlow<Int> = _durationSeconds.asStateFlow()

    private val _currentExperienceId = MutableStateFlow<String?>(null)
    override val currentExperienceId: StateFlow<String?> = _currentExperienceId.asStateFlow()

    private val _currentVideoFileName = MutableStateFlow<String?>(null)
    val currentVideoFileName: StateFlow<String?> = _currentVideoFileName.asStateFlow()

    private val _errorMessage = MutableStateFlow<String?>(null)
    val errorMessage: StateFlow<String?> = _errorMessage.asStateFlow()

    private val _videoType = MutableStateFlow(VideoType.FLAT)
    val videoType: StateFlow<VideoType> = _videoType.asStateFlow()

    private val _videoFormat = MutableStateFlow(VideoFormat.FLAT_2D)
    val videoFormat: StateFlow<VideoFormat> = _videoFormat.asStateFlow()

    // Timestamp when we launched the immersive 360° activity, used for grace period
    private var vrLaunchTimeMs: Long = 0L
    // Grace period before treating a missing bridge file as a crash (VR activity needs time to boot)
    private val VR_LAUNCH_GRACE_MS = 15_000L

    /**
     * True while MainActivity is transitioning to ImmersivePlaybackActivity.
     * Prevents MainActivity.onPause() from misidentifying the VR switch as a headset sleep.
     * Reset to false in stop().
     */
    var isLaunchingImmersive: Boolean = false
        private set

    private var currentSubtitlePreferences: SubtitlePreferences = SubtitlePreferences()

    // ── Single-process host (UnifiedActivity) ───────────────

    /**
     * In-process playback host. When set, [play]/[stop]/[pause]/[resume] are delegated to it
     * instead of the legacy ImmersivePlaybackActivity + VrPlaybackBridge path, and position/state
     * arrive via [updateFromUnifiedActivity]. Registered by UnifiedActivity in onCreate (before the
     * scene exists, so the first heartbeat command is already routed in-process) and cleared in
     * onDestroy.
     */
    @Volatile
    var surfaceProvider: PlaybackSurfaceProvider? = null

    /** True while the current (or last) playback was started through [surfaceProvider]. */
    @Volatile
    var isUsingSurfaceProvider: Boolean = false
        private set

    // ── Player access (for UI binding) ──────────────────────

    fun getPlayer(): ExoPlayer? = player

    override fun reportableSubtitleTracks(): List<String> {
        return reportableSubtitleTracks(currentVideoFileName.value)
    }

    fun reportableSubtitleTracks(videoFileName: String?): List<String> {
        if (videoFileName != null && !MediaFiles.isValidName(videoFileName)) return emptyList()
        return if (!videoFileName.isNullOrBlank()) {
            val forVideo = SubtitleResolver.reportableTracksForVideo(videoFileName, videoDir)
            if (forVideo.isNotEmpty()) forVideo else SubtitleResolver.reportableTracks(videoDir)
        } else {
            SubtitleResolver.reportableTracks(videoDir)
        }
    }

    // ── Playback control ────────────────────────────────────

    /**
     * Start playing a video file from VIDEO_DIR.
     *
     * @param videoFileName e.g. "echoes_of_the_deep.mp4"
     * @param experienceId  the UUID to echo back in heartbeats
     * @param subtitlePreferences subtitle toggle/language from the dashboard contract
     * @return true if playback started, false if the file was not found
     */
    fun play(
        videoFileName: String,
        experienceId: String,
        subtitlePreferences: SubtitlePreferences = SubtitlePreferences(),
        introVideoFileNames: List<String> = emptyList(),
    ): Boolean {
        if (!MediaFiles.isValidName(videoFileName) || introVideoFileNames.any { !MediaFiles.isValidName(it) }) {
            return rejectMediaName()
        }
        val candidate = MediaFiles.resolve(videoDir, videoFileName) ?: return rejectMediaName()
        if (introVideoFileNames.any { MediaFiles.resolve(videoDir, it) == null }) return rejectMediaName()

        Log.i(TAG, "play() videoFileName=$videoFileName experienceId=$experienceId")
        IdleLobbyBridge.terminateLobbyProcessIfRunning(appContext)
        IdleLobbyBridge.requestClose(appContext)
        currentSubtitlePreferences = subtitlePreferences

        // Check file exists (with fallback variant, e.g. Genesis.mp4 <-> Genesis_360.mp4)
        val actualVideoFile = if (candidate.isFile) {
            candidate
        } else {
            val altName = if (videoFileName.contains("_360")) {
                videoFileName.replace("_360", "")
            } else {
                val ext = videoFileName.substringAfterLast('.', "")
                val base = videoFileName.substringBeforeLast('.')
                if (ext.isNotEmpty()) "${base}_360.$ext" else "${base}_360"
            }
            val alt = MediaFiles.resolve(videoDir, altName)
            if (alt?.isFile == true) alt else candidate
        }
        val actualVideoFileName = actualVideoFile.name

        if (!actualVideoFile.isFile) {
            Log.e(TAG, "Video not found: $videoFileName")
            _errorMessage.value = "Video not found: $videoFileName"
            _playbackState.value = PlaybackState.ERROR
            return false
        }

        val resolvedFormat = videoFormatResolver.resolve(actualVideoFile)
        val detectedFormat = resolvedFormat.format
        val detectedType = detectedFormat.videoType
        Log.i(
            TAG,
            "Resolved video format via ${resolvedFormat.source.logLabel}: $detectedFormat ($detectedType) for $actualVideoFileName",
        )

        // Stop any current playback first
        val wasReplacingImmersive = stopForReplacement()
        _videoFormat.value = detectedFormat
        _videoType.value = detectedType

        surfaceProvider?.let { provider ->
            return playViaSurfaceProvider(
                provider = provider,
                actualVideoFileName = actualVideoFileName,
                experienceId = experienceId,
                subtitlePreferences = subtitlePreferences,
                introVideoFileNames = introVideoFileNames,
            )
        }

        if (detectedFormat.usesImmersiveActivity) {
            val immersiveQueue = buildImmersiveQueue(actualVideoFileName, introVideoFileNames)
            val firstImmersiveVideoFileName = immersiveQueue.firstOrNull() ?: actualVideoFileName
            val firstFile = MediaFiles.resolve(videoDir, firstImmersiveVideoFileName) ?: return rejectMediaName()
            val firstImmersiveFormat = videoFormatResolver.resolve(firstFile).format
            Log.i(
                TAG,
                "Launching immersive activity for first=$firstImmersiveVideoFileName main=$actualVideoFileName queue=$immersiveQueue with $firstImmersiveFormat",
            )
            if (!wasReplacingImmersive) {
                VrPlaybackBridge.clear(appContext)
            }
            wakeForPlaybackLaunch()
            HeartbeatService.immersiveLaunchInProgress = true
            val intent = Intent().apply {
                setClassName(appContext, "com.poetics.player.ui.ImmersivePlaybackActivity")
                putExtra("video_file_name", firstImmersiveVideoFileName)
                putExtra("experience_id", experienceId)
                putStringArrayListExtra(
                    com.poetics.player.ui.ImmersivePlaybackActivity.EXTRA_PLAYBACK_QUEUE_REMAINING,
                    ArrayList(immersiveQueue.drop(1)),
                )
                putExtra(com.poetics.player.ui.ImmersivePlaybackActivity.EXTRA_SUBTITLE_ENABLED, subtitlePreferences.enabled)
                putExtra(com.poetics.player.ui.ImmersivePlaybackActivity.EXTRA_SUBTITLE_LANGUAGE, subtitlePreferences.language)
                putExtra(VideoFormat.EXTRA_PROJECTION, firstImmersiveFormat.projection.name)
                putExtra(VideoFormat.EXTRA_STEREO_MODE, firstImmersiveFormat.stereoMode.name)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            }
            _currentExperienceId.value = experienceId
            _currentVideoFileName.value = actualVideoFileName
            _playbackState.value = PlaybackState.LOADING
            _errorMessage.value = null
            vrLaunchTimeMs = System.currentTimeMillis()
            isLaunchingImmersive = true   // suppress onPause kiosk trigger during VR switch
            appContext.startActivity(intent)
            return true
        }

        // For flat videos, use the embedded ExoPlayer
        wakeForPlaybackLaunch()
        val exo = player ?: ExoPlayer.Builder(appContext).build().also {
            player = it
            attachListener(it)
        }

        val preparedSubtitles = SubtitleResolver.preparePlayback(actualVideoFileName, subtitlePreferences, videoDir)

        // Configure and start
        exo.repeatMode = Player.REPEAT_MODE_OFF
        SubtitleTrackSelector.apply(exo, currentSubtitlePreferences)
        exo.setMediaItem(preparedSubtitles.mediaItem, 0L)
        exo.playWhenReady = true
        exo.prepare()

        _currentExperienceId.value = experienceId
        _currentVideoFileName.value = actualVideoFileName
        _playbackState.value = PlaybackState.LOADING
        _errorMessage.value = null

        return true
    }

    private fun buildImmersiveQueue(
        mainVideoFileName: String,
        introVideoFileNames: List<String>,
    ): List<String> {
        val queue = mutableListOf<String>()
        introVideoFileNames.forEach { introVideoFileName ->
            val introVideoFile = MediaFiles.resolve(videoDir, introVideoFileName) ?: return@forEach
            if (!introVideoFile.isFile) {
                Log.w(TAG, "Intro video missing, skipping before immersive launch: ${introVideoFile.absolutePath}")
                return@forEach
            }
            queue += introVideoFileName
        }
        queue += mainVideoFileName
        return queue
    }

    private fun rejectMediaName(): Boolean {
        Log.w(TAG, "Rejected media path: commands must use a file name inside the media directory")
        _errorMessage.value = "Invalid media file name"
        _playbackState.value = PlaybackState.ERROR
        return false
    }

    /**
     * Single-process path: hand the (already validated) queue to the in-process host.
     * Every format — flat or immersive — is rendered by the host's Spatial SDK panel,
     * so no embedded ExoPlayer, immersive Intent, or bridge file is involved.
     */
    private fun playViaSurfaceProvider(
        provider: PlaybackSurfaceProvider,
        actualVideoFileName: String,
        experienceId: String,
        subtitlePreferences: SubtitlePreferences,
        introVideoFileNames: List<String>,
    ): Boolean {
        val queue = buildImmersiveQueue(actualVideoFileName, introVideoFileNames)
        val firstVideoFileName = queue.firstOrNull() ?: actualVideoFileName
        val firstFile = MediaFiles.resolve(videoDir, firstVideoFileName) ?: return rejectMediaName()
        val firstFormat = videoFormatResolver.resolve(firstFile).format
        Log.i(
            TAG,
            "Delegating playback to in-process host first=$firstVideoFileName main=$actualVideoFileName queue=$queue with $firstFormat",
        )

        wakeForPlaybackLaunch()
        isUsingSurfaceProvider = true
        isLaunchingImmersive = false
        HeartbeatService.immersiveLaunchInProgress = false
        _currentExperienceId.value = experienceId
        _currentVideoFileName.value = actualVideoFileName
        _playbackState.value = PlaybackState.LOADING
        _errorMessage.value = null
        vrLaunchTimeMs = System.currentTimeMillis()

        val started = runCatching {
            provider.startPlayback(
                videoFileName = firstVideoFileName,
                experienceId = experienceId,
                format = firstFormat,
                subtitlePreferences = subtitlePreferences,
                introVideoFileNames = queue.drop(1),
            )
        }
        started.onFailure { error ->
            Log.e(TAG, "In-process playback host failed to start $firstVideoFileName", error)
            reportError(error.message ?: "Playback host failed to start")
        }
        return started.isSuccess
    }

    /** Stop playback and return to idle (§3 "stop" command). */
    fun stop() {
        Log.i(TAG, "stop()")
        isLaunchingImmersive = false  // clear flag — VR activity is done or stopping
        if (isUsingSurfaceProvider) {
            // Single-process host: stop in-process, never touch the cross-process bridge.
            isUsingSurfaceProvider = false
            runCatching { surfaceProvider?.stopPlayback() }
                .onFailure { Log.w(TAG, "In-process playback host failed to stop", it) }
        } else if (_videoFormat.value.usesImmersiveActivity) {
            // For 360° videos, send stop command via cross-process bridge.
            // Do NOT call VrPlaybackBridge.clear() here — the command file must stay
            // until the VR process's positionUpdater reads it (up to 500ms poll interval).
            // The VR activity clears the bridge in its own onDestroy().
            VrPlaybackBridge.writeCommand(appContext, "stop")
        }
        stopInternal()
        _playbackState.value = PlaybackState.IDLE
        _currentExperienceId.value = null
        _currentVideoFileName.value = null
        currentSubtitlePreferences = SubtitlePreferences()
        _positionSeconds.value = 0
        _durationSeconds.value = 0
        _videoFormat.value = VideoFormat.FLAT_2D
        _videoType.value = VideoType.FLAT
        vrLaunchTimeMs = 0L
        HeartbeatService.immersiveLaunchInProgress = false
        // Bridge cleared by VR process onDestroy — don't clear here for 360°
    }

    /** Pause the current video (§3 "pause" command). */
    fun pause(): Boolean {
        if (isUsingSurfaceProvider) {
            if (_playbackState.value != PlaybackState.PLAYING) return false
            val paused = surfaceProvider?.pausePlayback() == true
            if (paused) _playbackState.value = PlaybackState.PAUSED
            return paused
        }

        // For 360° videos, send pause command via cross-process bridge
        if (_videoFormat.value.usesImmersiveActivity) {
            if (_playbackState.value != PlaybackState.PLAYING) return false
            VrPlaybackBridge.writeCommand(appContext, "pause")
            // State will be updated when the VR process reads the command and updates the bridge
            return true
        }

        val exo = player ?: return false
        if (!exo.isPlaying && _playbackState.value != PlaybackState.PLAYING) return false
        exo.pause()
        _playbackState.value = PlaybackState.PAUSED
        return true
    }

    /** Resume the current video (§3 "resume" command). */
    fun resume(): Boolean {
        if (isUsingSurfaceProvider) {
            if (_playbackState.value != PlaybackState.PAUSED) return false
            val resumed = surfaceProvider?.resumePlayback() == true
            if (resumed) _playbackState.value = PlaybackState.PLAYING
            return resumed
        }

        if (_videoFormat.value.usesImmersiveActivity) {
            if (_playbackState.value != PlaybackState.PAUSED) return false
            VrPlaybackBridge.writeCommand(appContext, "resume")
            return true
        }

        val exo = player ?: return false
        if (_playbackState.value != PlaybackState.PAUSED) return false
        exo.play()
        _playbackState.value = PlaybackState.PLAYING
        return true
    }

    /** Set audio volume (§3 "set_volume" command, level in 0.0..1.0). */
    fun setVolume(level: Float): Boolean {
        val clamped = level.coerceIn(0f, 1f)
        val audioManager = appContext.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return false
        val maxVol = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val target = (clamped * maxVol).toInt()
        audioManager.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0)
        Log.i(TAG, "setVolume level=$clamped target=$target/$maxVol")
        // The in-process host shares this AudioManager stream, so no bridge command is needed.
        if (!isUsingSurfaceProvider && _videoFormat.value.usesImmersiveActivity) {
            VrPlaybackBridge.writeCommand(appContext, "volume:$clamped")
        }
        return true
    }

    /** Update position — called periodically by the heartbeat or a ticker. */
    override fun updatePosition() {
        // Single-process host pushes position/state via updateFromUnifiedActivity().
        if (isUsingSurfaceProvider) return

        // For 360° videos, read position and state from the cross-process bridge file
        if (_videoFormat.value.usesImmersiveActivity) {
            val bridgeData = VrPlaybackBridge.readPosition(appContext)
            if (bridgeData != null) {
                if (bridgeData.state == PlaybackState.PLAYING ||
                    bridgeData.state == PlaybackState.PAUSED ||
                    bridgeData.state == PlaybackState.ERROR
                ) {
                    isLaunchingImmersive = false
                    HeartbeatService.immersiveLaunchInProgress = false
                }
                _positionSeconds.value = bridgeData.positionSeconds
                _durationSeconds.value = bridgeData.durationSeconds
                if (_playbackState.value != bridgeData.state) {
                    Log.i(TAG, "VR playback state changed: ${_playbackState.value} -> ${bridgeData.state}")
                    _playbackState.value = bridgeData.state
                }
            } else {
                // Bridge file is missing or stale. If we think we're playing/paused, the VR activity may have exited/crashed.
                // But give the VR activity a grace period to boot up before assuming it's dead.
                val elapsed = System.currentTimeMillis() - vrLaunchTimeMs
                if ((_playbackState.value == PlaybackState.PLAYING || _playbackState.value == PlaybackState.PAUSED)
                    && elapsed > VR_LAUNCH_GRACE_MS) {
                    Log.i(TAG, "VR playback bridge file missing or stale after ${elapsed}ms. Transitioning to IDLE.")
                    stop()
                } else {
                    Log.d(TAG, "VR bridge not ready yet (${elapsed}ms since launch, grace=${VR_LAUNCH_GRACE_MS}ms)")
                }
            }
            return
        }

        // For flat videos, read directly from the local ExoPlayer
        val exo = player ?: return
        if (exo.duration > 0) {
            _positionSeconds.value = (exo.currentPosition / 1000).toInt()
            _durationSeconds.value = (exo.duration / 1000).toInt()
        }
    }

    /** Release the player entirely (call on app shutdown). */
    fun release() {
        if (isUsingSurfaceProvider) {
            isUsingSurfaceProvider = false
            runCatching { surfaceProvider?.stopPlayback() }
        }
        player?.release()
        player = null
        currentSubtitlePreferences = SubtitlePreferences()
        _playbackState.value = PlaybackState.IDLE
    }

    // ── Single-process host callbacks ───────────────────────

    /**
     * Called by the in-process host (UnifiedActivity) to push playback progress and state.
     * Replaces VrPlaybackBridge file polling when [surfaceProvider] is in use.
     */
    fun updateFromUnifiedActivity(
        positionSec: Int,
        durationSec: Int,
        state: PlaybackState,
        experienceId: String?,
        videoFileName: String?,
    ) {
        if (!isUsingSurfaceProvider) {
            Log.d(TAG, "Ignoring host state update ($state) — no in-process playback active")
            return
        }
        _positionSeconds.value = positionSec.coerceAtLeast(0)
        _durationSeconds.value = durationSec.coerceAtLeast(0)
        if (_playbackState.value != state) {
            Log.i(TAG, "State update from in-process host: ${_playbackState.value} -> $state")
            _playbackState.value = state
        }
        if (experienceId != null) _currentExperienceId.value = experienceId
        if (videoFileName != null) _currentVideoFileName.value = videoFileName
    }

    /** Called by the in-process host when ExoPlayer reports an unrecoverable error. */
    fun reportError(message: String) {
        Log.e(TAG, "Playback error reported by host: $message")
        _errorMessage.value = message
        _playbackState.value = PlaybackState.ERROR
    }

    // ── Internal ────────────────────────────────────────────

    private fun stopInternal() {
        player?.let {
            it.stop()
            it.clearMediaItems()
        }
    }

    private fun stopForReplacement(): Boolean {
        if (isUsingSurfaceProvider) {
            isUsingSurfaceProvider = false
            runCatching { surfaceProvider?.stopPlayback() }
                .onFailure { Log.w(TAG, "In-process playback host failed to stop for replacement", it) }
            stopInternal()
            isLaunchingImmersive = false
            HeartbeatService.immersiveLaunchInProgress = false
            return false
        }
        val wasImmersive = _videoFormat.value.usesImmersiveActivity
        if (_videoFormat.value.usesImmersiveActivity) {
            VrPlaybackBridge.writeCommand(appContext, "stop")
        }
        stopInternal()
        isLaunchingImmersive = false
        HeartbeatService.immersiveLaunchInProgress = false
        return wasImmersive
    }

    private fun attachListener(exo: ExoPlayer) {
        exo.addListener(object : Player.Listener {

            override fun onTracksChanged(tracks: Tracks) {
                SubtitleTrackSelector.apply(exo, currentSubtitlePreferences, tracks)
            }

            override fun onPlaybackStateChanged(state: Int) {
                when (state) {
                    Player.STATE_BUFFERING -> {
                        _playbackState.value = PlaybackState.LOADING
                    }
                    Player.STATE_READY -> {
                        if (exo.playWhenReady) {
                            _playbackState.value = PlaybackState.PLAYING
                            // Capture real duration once decoder reports it
                            if (exo.duration > 0) {
                                _durationSeconds.value = (exo.duration / 1000).toInt()
                            }
                        }
                    }
                    Player.STATE_ENDED -> {
                        Log.i(TAG, "Video ended naturally")
                        _playbackState.value = PlaybackState.FINISHED
                        // Caller (HeartbeatService) will flip to IDLE after one heartbeat tick
                    }
                    Player.STATE_IDLE -> {
                        // Only set IDLE if we're not in a transient state
                    }
                }
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                if (isPlaying) {
                    _playbackState.value = PlaybackState.PLAYING
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                Log.e(TAG, "Player error: ${error.message}", error)
                _playbackState.value = PlaybackState.ERROR
                _errorMessage.value = error.message ?: "Unknown playback error"
            }
        })
    }

    private fun wakeForPlaybackLaunch() {
        val powerManager = appContext.getSystemService(Context.POWER_SERVICE) as? PowerManager ?: return
        if (powerManager.isInteractive) return

        @Suppress("DEPRECATION")
        val wakeLock = powerManager.newWakeLock(
            PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
            "${appContext.packageName}:playback-launch",
        )
        runCatching {
            wakeLock.acquire(5_000L)
            Log.i(TAG, "Acquired wake lock to wake display for playback launch")
        }.onFailure { error ->
            Log.w(TAG, "Failed to acquire playback launch wake lock", error)
        }
    }

    companion object {
        const val EXTRA_INTRO_VIDEO_FILE_NAMES = "intro_video_file_names"
        private const val TAG = "PlaybackManager"
    }
}

/** Playback states matching the spec's enum for `playback_state`. */
enum class PlaybackState(val wireValue: String) {
    IDLE("idle"),
    LOADING("loading"),
    PLAYING("playing"),
    PAUSED("paused"),
    FINISHED("finished"),
    ERROR("error"),
}
