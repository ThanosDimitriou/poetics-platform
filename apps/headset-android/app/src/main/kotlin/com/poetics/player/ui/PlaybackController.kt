package com.poetics.player.ui

import android.content.Context
import android.os.Handler
import android.util.Log
import android.view.Surface
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.text.CueGroup
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import com.poetics.player.Constants
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.playback.PlaybackState
import com.poetics.player.playback.SubtitleResolver
import com.poetics.player.playback.SubtitleTrackSelector
import com.poetics.player.playback.VideoFormat
import com.poetics.player.playback.VideoFormatResolver
import java.io.File

/**
 * Manages ExoPlayer lifecycle, playback queue, position tracking,
 * and completion fallback logic. Extracted from UnifiedActivity.
 */
class PlaybackController(
    private val context: Context,
    private val handler: Handler,
    private val playbackManager: PlaybackManager,
    private val videoFormatResolver: VideoFormatResolver,
    private val subtitleController: SubtitleController,
    private val onPlaybackFinished: () -> Unit,
    private val onError: (String) -> Unit,
) {

    companion object {
        private const val TAG = "PlaybackController"
        private const val POSITION_UPDATE_INTERVAL_MS = 500L
        private const val END_OF_ITEM_GRACE_MS = 250L
    }

    var exoPlayer: ExoPlayer? = null
        private set
    var currentSurface: Surface? = null
    var currentVideoFormat: VideoFormat = VideoFormat.FLAT_2D
    var currentSubtitlePreferences: SubtitlePreferences = SubtitlePreferences()
    var currentVideoFileName: String? = null
    var currentExperienceId: String? = null
    var playbackQueueRemaining: List<String> = emptyList()
    var pausedByLifecycle: Boolean = false
    var terminalPositionHandled: Boolean = false

    private var completionFallbackVideoFileName: String? = null

    // ── Public API ──────────────────────────────────────────

    fun startPlaybackOnSurface(surface: Surface) {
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
        subtitleController.resetForNewPlayback()
        terminalPositionHandled = false

        val wasExistingPlayer = exoPlayer != null
        val player = createPlayerIfNeeded(surface)
        player.setVideoSurface(surface)
        if (wasExistingPlayer) {
            player.stop()
            player.clearMediaItems()
        }
        player.repeatMode = Player.REPEAT_MODE_OFF
        subtitleController.clearSubtitleOverlay()
        val preparedSubtitles = SubtitleResolver.preparePlayback(videoFileName, currentSubtitlePreferences)
        subtitleController.availableSidecars = preparedSubtitles.sidecars
        SubtitleTrackSelector.apply(player, currentSubtitlePreferences)
        player.setMediaItem(preparedSubtitles.mediaItem, 0L)
        player.playWhenReady = true
        player.prepare()

        pausedByLifecycle = false
        updatePlaybackManagerState()
        handler.post(positionUpdater)

        Log.i(TAG, "Playing video: $videoFileName with $currentVideoFormat")
    }

    fun stopPlayback() {
        Log.i(TAG, "stopPlayback()")
        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        exoPlayer?.stop()
        exoPlayer?.clearMediaItems()
        subtitleController.clearSubtitleOverlay()

        currentVideoFileName = null
        currentExperienceId = null
        playbackQueueRemaining = emptyList()
        pausedByLifecycle = false
        terminalPositionHandled = false
        currentVideoFormat = VideoFormat.FLAT_2D
    }

    fun pausePlayback(): Boolean {
        val player = exoPlayer ?: return false
        if (!player.isPlaying) return false
        player.pause()
        updatePlaybackManagerState()
        return true
    }

    fun release() {
        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        exoPlayer?.release()
        exoPlayer = null
        currentSurface = null
    }

    // ── State reporting ─────────────────────────────────────

    fun updatePlaybackManagerState() {
        val player = exoPlayer ?: return
        val positionSec = (player.currentPosition / 1000).toInt()
        val durationSec = if (player.duration > 0L) (player.duration / 1000).toInt() else 0
        val state = when {
            player.playbackState == Player.STATE_BUFFERING -> PlaybackState.LOADING
            player.playbackState == Player.STATE_ENDED -> PlaybackState.FINISHED
            player.isPlaying -> PlaybackState.PLAYING
            else -> PlaybackState.PAUSED
        }
        playbackManager.updateFromUnifiedActivity(positionSec, durationSec, state, currentExperienceId, currentVideoFileName)
    }

    // ── Queue management ────────────────────────────────────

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

    // ── Position updater ────────────────────────────────────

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
                subtitleController.clearSubtitleOverlay()
                if (!playNextQueuedItemIfNeeded()) {
                    stopPlayback()
                    onPlaybackFinished()
                }
                return
            }

            updatePlaybackManagerState()
            subtitleController.updateSidecarSubtitleOverlay(player?.currentPosition ?: 0L)
            handler.postDelayed(this, POSITION_UPDATE_INTERVAL_MS)
        }
    }

    // ── Completion fallback ─────────────────────────────────

    private val completionFallbackRunnable = Runnable {
        val player = exoPlayer ?: return@Runnable
        if (terminalPositionHandled) return@Runnable
        terminalPositionHandled = true
        Log.i(TAG, "Timed completion fallback fired for $currentVideoFileName")
        subtitleController.clearSubtitleOverlay()
        if (!playNextQueuedItemIfNeeded()) {
            stopPlayback()
            onPlaybackFinished()
        }
    }

    fun scheduleCompletionFallbackIfNeeded(player: ExoPlayer) {
        val durationMs = player.duration
        val videoFileName = currentVideoFileName
        if (durationMs <= 0L || terminalPositionHandled || videoFileName.isNullOrBlank()) return
        if (completionFallbackVideoFileName == videoFileName) return

        completionFallbackVideoFileName = videoFileName
        val delayMs = durationMs + 1_000L
        Log.i(TAG, "Scheduling completion fallback for $videoFileName in ${delayMs}ms")
        handler.postDelayed(completionFallbackRunnable, delayMs)
    }

    fun cancelCompletionFallback() {
        handler.removeCallbacks(completionFallbackRunnable)
        completionFallbackVideoFileName = null
    }

    // ── Player creation ─────────────────────────────────────

    private fun createPlayerIfNeeded(surface: Surface): ExoPlayer {
        val renderersFactory = DefaultRenderersFactory(context)
            .setEnableDecoderFallback(true)
        return exoPlayer ?: ExoPlayer.Builder(context, renderersFactory).build().also { player ->
            exoPlayer = player
            player.setVideoSurface(surface)
            player.repeatMode = Player.REPEAT_MODE_OFF
            player.addListener(object : Player.Listener {
                override fun onTracksChanged(tracks: Tracks) {
                    SubtitleTrackSelector.apply(player, currentSubtitlePreferences, tracks)
                    subtitleController.syncSelectedSidecarOverlay(player.currentTracks)
                }

                override fun onCues(cueGroup: CueGroup) {
                    subtitleController.updateSubtitleOverlay(cueGroup.cues)
                }

                override fun onPlaybackStateChanged(playbackState: Int) {
                    scheduleCompletionFallbackIfNeeded(player)
                    if (playbackState == Player.STATE_ENDED) {
                        cancelCompletionFallback()
                        subtitleController.clearSubtitleOverlay()
                        if (playNextQueuedItemIfNeeded()) return
                        updatePlaybackManagerState()
                        Log.i(TAG, "Playback finished — returning to lobby")
                        stopPlayback()
                        onPlaybackFinished()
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
                    onError(error.message ?: "Unknown playback error")
                    stopPlayback()
                    onPlaybackFinished()
                }
            })
        }
    }
}
