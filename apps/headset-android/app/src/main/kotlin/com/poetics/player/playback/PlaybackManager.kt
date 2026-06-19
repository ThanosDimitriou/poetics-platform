package com.poetics.player.playback

import android.content.Context
import android.util.Log
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.poetics.player.Constants
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.realtime.PlaybackStateSource
import java.io.File
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Manages playback state as Kotlin Flows and delegates actual media playback
 * to [UnifiedActivity] via the [PlaybackSurfaceProvider] interface.
 *
 * In the single-process architecture, PlaybackManager no longer owns ExoPlayer
 * directly for 360° videos or uses cross-process bridges. Instead:
 *   - For all video types, it asks the [PlaybackSurfaceProvider] (UnifiedActivity)
 *     to start playback with the resolved video format.
 *   - UnifiedActivity owns the ExoPlayer and calls [updateFromUnifiedActivity]
 *     to push position/state updates back.
 *   - PlaybackManager remains the single source of truth for playback state Flows
 *     consumed by HeartbeatService, MainViewModel, and the dashboard.
 */
class PlaybackManager(
    context: Context,
    private val videoDir: File = File(Constants.VIDEO_DIR),
    private val videoFormatResolver: VideoFormatResolver = CachedVideoFormatResolver.create(context),
) : PlaybackStateSource {

    private val appContext = context.applicationContext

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

    private var currentSubtitlePreferences: SubtitlePreferences = SubtitlePreferences()

    /**
     * Reference to the UnifiedActivity for delegating playback operations.
     * Set/cleared by UnifiedActivity in onSceneReady/onDestroy.
     */
    var surfaceProvider: PlaybackSurfaceProvider? = null

    // ── Player access (for backward compat with MainViewModel) ──

    fun getPlayer(): ExoPlayer? = null  // ExoPlayer is now owned by UnifiedActivity

    override fun reportableSubtitleTracks(): List<String> {
        return reportableSubtitleTracks(currentVideoFileName.value)
    }

    fun reportableSubtitleTracks(videoFileName: String?): List<String> {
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
     * Resolves the video format and delegates to UnifiedActivity
     * via the PlaybackSurfaceProvider interface.
     */
    fun play(
        videoFileName: String,
        experienceId: String,
        subtitlePreferences: SubtitlePreferences = SubtitlePreferences(),
        introVideoFileNames: List<String> = emptyList(),
    ): Boolean {
        Log.i(TAG, "play() videoFileName=$videoFileName experienceId=$experienceId")
        currentSubtitlePreferences = subtitlePreferences

        // Check file exists
        val videoFile = File(videoDir, videoFileName)
        if (!videoFile.exists()) {
            Log.e(TAG, "Video not found: $videoFileName")
            _errorMessage.value = "Video not found: $videoFileName"
            _playbackState.value = PlaybackState.ERROR
            return false
        }

        val resolvedFormat = videoFormatResolver.resolve(videoFile)
        val detectedFormat = resolvedFormat.format
        val detectedType = detectedFormat.videoType
        Log.i(
            TAG,
            "Resolved video format via ${resolvedFormat.source.logLabel}: $detectedFormat ($detectedType) for $videoFileName",
        )

        // Stop any current playback first
        surfaceProvider?.stopPlayback()

        _videoFormat.value = detectedFormat
        _videoType.value = detectedType
        _currentExperienceId.value = experienceId
        _currentVideoFileName.value = videoFileName
        _playbackState.value = PlaybackState.LOADING
        _errorMessage.value = null

        // Build the intro queue
        val queue = buildImmersiveQueue(videoFileName, introVideoFileNames)

        // Delegate to UnifiedActivity
        val provider = surfaceProvider
        if (provider == null) {
            Log.e(TAG, "No PlaybackSurfaceProvider — cannot start playback")
            _playbackState.value = PlaybackState.ERROR
            _errorMessage.value = "Playback not available"
            return false
        }

        val firstVideoFileName = queue.firstOrNull() ?: videoFileName
        val firstFormat = videoFormatResolver.resolve(File(videoDir, firstVideoFileName)).format

        provider.startPlayback(
            videoFileName = firstVideoFileName,
            experienceId = experienceId,
            format = firstFormat,
            subtitlePreferences = subtitlePreferences,
            introVideoFileNames = queue.drop(1),
        )
        return true
    }

    private fun buildImmersiveQueue(
        mainVideoFileName: String,
        introVideoFileNames: List<String>,
    ): List<String> {
        val queue = mutableListOf<String>()
        introVideoFileNames.forEach { introVideoFileName ->
            val introVideoFile = File(videoDir, introVideoFileName)
            if (!introVideoFile.exists()) {
                Log.w(TAG, "Intro video missing, skipping: ${introVideoFile.absolutePath}")
                return@forEach
            }
            queue += introVideoFileName
        }
        queue += mainVideoFileName
        return queue
    }

    /** Stop playback and return to idle. */
    fun stop() {
        Log.i(TAG, "stop()")
        surfaceProvider?.stopPlayback()
        _playbackState.value = PlaybackState.IDLE
        _currentExperienceId.value = null
        _currentVideoFileName.value = null
        currentSubtitlePreferences = SubtitlePreferences()
        _positionSeconds.value = 0
        _durationSeconds.value = 0
        _videoFormat.value = VideoFormat.FLAT_2D
        _videoType.value = VideoType.FLAT
    }

    /** Pause the current video. */
    fun pause(): Boolean {
        if (_playbackState.value != PlaybackState.PLAYING) return false
        val paused = surfaceProvider?.pausePlayback() ?: false
        if (paused) {
            _playbackState.value = PlaybackState.PAUSED
        }
        return paused
    }

    /**
     * Called by UnifiedActivity to push playback state updates.
     * Replaces the old VrPlaybackBridge file polling.
     */
    fun updateFromUnifiedActivity(
        positionSec: Int,
        durationSec: Int,
        state: PlaybackState,
        experienceId: String?,
        videoFileName: String?,
    ) {
        _positionSeconds.value = positionSec
        _durationSeconds.value = durationSec
        if (_playbackState.value != state) {
            Log.i(TAG, "State update from UnifiedActivity: ${_playbackState.value} -> $state")
            _playbackState.value = state
        }
        if (experienceId != null) _currentExperienceId.value = experienceId
        if (videoFileName != null) _currentVideoFileName.value = videoFileName
    }

    /**
     * Called by UnifiedActivity when a player error occurs.
     */
    fun reportError(message: String) {
        _errorMessage.value = message
        _playbackState.value = PlaybackState.ERROR
    }

    /** Update position — called periodically by the heartbeat. */
    override fun updatePosition() {
        // In the single-process architecture, position is pushed by
        // UnifiedActivity via updateFromUnifiedActivity(). No polling needed.
    }

    /** Release the player entirely (call on app shutdown). */
    fun release() {
        currentSubtitlePreferences = SubtitlePreferences()
        _playbackState.value = PlaybackState.IDLE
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

/**
 * Interface for UnifiedActivity to receive playback commands from PlaybackManager.
 * Replaces the old cross-process Intent + VrPlaybackBridge mechanism.
 */
interface PlaybackSurfaceProvider {
    fun startPlayback(
        videoFileName: String,
        experienceId: String,
        format: VideoFormat,
        subtitlePreferences: SubtitlePreferences = SubtitlePreferences(),
        introVideoFileNames: List<String> = emptyList(),
    )
    fun stopPlayback()
    fun pausePlayback(): Boolean
}
