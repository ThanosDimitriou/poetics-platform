package com.poetics.kiosk.playback

import android.content.Context
import android.util.Log
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.poetics.kiosk.Constants
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

/**
 * Kiosk playback engine — simplified ExoPlayer wrapper for offline playback.
 *
 * Extracted safe behavior from the headset app's PlaybackManager:
 *   - Play video files directly from VIDEO_DIR.
 *   - Fullscreen, non-looping, flat video only (no VR/360°).
 *   - On natural end → FINISHED → IDLE.
 *   - Optional sidecar subtitle attachment.
 *
 * No VR, no heartbeat, no dashboard coupling.
 */
class KioskPlaybackEngine(
    context: Context,
    private val videoDir: File = File(Constants.VIDEO_DIR),
) {
    private val appContext = context.applicationContext

    // ── Observable state ────────────────────────────────────

    private val _playbackState = MutableStateFlow(PlaybackState.IDLE)
    val playbackState: StateFlow<PlaybackState> = _playbackState.asStateFlow()

    private val _positionSeconds = MutableStateFlow(0)
    val positionSeconds: StateFlow<Int> = _positionSeconds.asStateFlow()

    private val _durationSeconds = MutableStateFlow(0)
    val durationSeconds: StateFlow<Int> = _durationSeconds.asStateFlow()

    private val _currentVideoFileName = MutableStateFlow<String?>(null)
    val currentVideoFileName: StateFlow<String?> = _currentVideoFileName.asStateFlow()

    private val _errorMessage = MutableStateFlow<String?>(null)
    val errorMessage: StateFlow<String?> = _errorMessage.asStateFlow()

    // ── Player ──────────────────────────────────────────────

    private var player: ExoPlayer? = null
    private var subtitlesEnabled: Boolean = false

    /**
     * Start playing a video file from VIDEO_DIR.
     *
     * @param videoFileName e.g. "echoes_of_the_deep.mp4"
     * @param enableSubtitles whether to attach sidecar subtitle files
     * @return true if playback started, false if the file was not found
     */
    fun play(videoFileName: String, enableSubtitles: Boolean = false): Boolean {
        Log.i(TAG, "play() videoFileName=$videoFileName subtitles=$enableSubtitles")
        subtitlesEnabled = enableSubtitles

        val videoFile = File(videoDir, videoFileName)
        if (!videoFile.exists()) {
            Log.e(TAG, "Video not found: $videoFileName")
            _errorMessage.value = "Video not found: $videoFileName"
            _playbackState.value = PlaybackState.ERROR
            return false
        }

        // Stop any current playback
        stopInternal()

        // Build ExoPlayer if needed
        val exo = player ?: ExoPlayer.Builder(appContext).build().also {
            player = it
            attachListener(it)
        }

        // Build MediaItem with optional subtitles
        val mediaItem = SubtitleResolver.buildMediaItem(videoFileName, enableSubtitles, videoDir)

        exo.repeatMode = Player.REPEAT_MODE_OFF
        exo.setMediaItem(mediaItem, 0L)
        exo.playWhenReady = true
        exo.prepare()

        _currentVideoFileName.value = videoFileName
        _playbackState.value = PlaybackState.LOADING
        _errorMessage.value = null

        return true
    }

    /** Stop playback and return to IDLE. */
    fun stop() {
        Log.i(TAG, "stop()")
        stopInternal()
        _playbackState.value = PlaybackState.IDLE
        _currentVideoFileName.value = null
        _positionSeconds.value = 0
        _durationSeconds.value = 0
        _errorMessage.value = null
    }

    /** Pause playback. */
    fun pause(): Boolean {
        val exo = player ?: return false
        if (!exo.isPlaying) return false
        exo.pause()
        _playbackState.value = PlaybackState.PAUSED
        return true
    }

    /** Resume from pause. */
    fun resume(): Boolean {
        val exo = player ?: return false
        if (exo.isPlaying) return false
        exo.play()
        _playbackState.value = PlaybackState.PLAYING
        return true
    }

    /** Update position from the player. Call periodically. */
    fun updatePosition() {
        val exo = player ?: return
        if (exo.duration > 0) {
            _positionSeconds.value = (exo.currentPosition / 1000).toInt()
            _durationSeconds.value = (exo.duration / 1000).toInt()
        }
    }

    /** Release the player entirely. Call on app shutdown. */
    fun release() {
        player?.release()
        player = null
        _playbackState.value = PlaybackState.IDLE
        _currentVideoFileName.value = null
        _positionSeconds.value = 0
        _durationSeconds.value = 0
        _errorMessage.value = null
    }

    /** Whether the player is currently playing. */
    fun isPlaying(): Boolean = player?.isPlaying == true

    /** Expose the ExoPlayer instance for UI binding (PlayerView). */
    fun getPlayer(): ExoPlayer? = player

    // ── Internal ────────────────────────────────────────────

    private fun stopInternal() {
        player?.let {
            it.stop()
            it.clearMediaItems()
        }
    }

    private fun attachListener(exo: ExoPlayer) {
        exo.addListener(object : Player.Listener {

            override fun onPlaybackStateChanged(state: Int) {
                when (state) {
                    Player.STATE_BUFFERING -> {
                        _playbackState.value = PlaybackState.LOADING
                    }
                    Player.STATE_READY -> {
                        if (exo.playWhenReady) {
                            _playbackState.value = PlaybackState.PLAYING
                            if (exo.duration > 0) {
                                _durationSeconds.value = (exo.duration / 1000).toInt()
                            }
                        }
                    }
                    Player.STATE_ENDED -> {
                        Log.i(TAG, "Video ended naturally")
                        _playbackState.value = PlaybackState.FINISHED
                    }
                    Player.STATE_IDLE -> { /* transient */ }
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

    companion object {
        private const val TAG = "KioskPlaybackEngine"
    }
}
