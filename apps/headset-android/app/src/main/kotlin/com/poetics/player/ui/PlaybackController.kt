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
import com.poetics.player.playback.MediaFiles
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.playback.PlaybackState
import com.poetics.player.playback.SubtitleResolver
import com.poetics.player.playback.SubtitleTrackSelector
import com.poetics.player.playback.VideoFormat
import com.poetics.player.playback.VideoFormatResolver
import java.io.File

/**
 * Owns the render surface that video frames are drawn into. In the Spatial SDK the
 * surface belongs to a panel entity whose shape/stereo settings are fixed at creation,
 * so a format change requires recreating the entity; the SDK then hands a fresh
 * [Surface] back asynchronously via [PlaybackController.onSurfaceReady].
 */
interface VideoSurfaceHost {
    /**
     * Ensure a video surface exists for [format]. Implementations recreate the panel
     * entity when the shape/stereo settings differ (or always, to be safe) and must
     * eventually call [PlaybackController.onSurfaceReady] with the new surface.
     */
    fun requestVideoSurface(format: VideoFormat)
}

/**
 * Manages ExoPlayer lifecycle, the intro → main playback queue, position reporting
 * and completion fallbacks for [UnifiedActivity].
 *
 * Playback never starts until the host reports a registered [Surface]: [beginPlayback]
 * records the request and sets [awaitingSurface]; the actual `prepare()` happens in
 * [onSurfaceReady]. This removes the "obsolete surface" race that the multi-process
 * ImmersivePlaybackActivity had to work around with retries.
 *
 * State pushes to [PlaybackManager] are guarded so that the ExoPlayer `STATE_IDLE`
 * emitted by `stop()`/`clearMediaItems()` can never overwrite a terminal
 * FINISHED/ERROR or a fresh LOADING with a spurious PAUSED.
 *
 * All methods must be called on the main thread.
 */
class PlaybackController(
    private val context: Context,
    private val handler: Handler,
    private val playbackManager: PlaybackManager,
    private val videoFormatResolver: VideoFormatResolver,
    private val subtitleController: SubtitleController,
    private val surfaceHost: VideoSurfaceHost,
    private val onPlaybackFinished: () -> Unit,
    private val onError: (String) -> Unit,
    private val videoDir: File = File(Constants.VIDEO_DIR),
) {

    companion object {
        private const val TAG = "PlaybackController"
        private const val POSITION_UPDATE_INTERVAL_MS = 500L
        private const val END_OF_ITEM_GRACE_MS = 250L
        private const val COMPLETION_FALLBACK_SLACK_MS = 1_000L
    }

    var exoPlayer: ExoPlayer? = null
        private set
    var currentSurface: Surface? = null
        private set

    /** True between [beginPlayback]/queue advance and the matching [onSurfaceReady]. */
    var awaitingSurface: Boolean = false
        private set

    var currentVideoFormat: VideoFormat = VideoFormat.FLAT_2D
        private set
    var currentSubtitlePreferences: SubtitlePreferences = SubtitlePreferences()
        private set
    var currentVideoFileName: String? = null
        private set
    var currentExperienceId: String? = null
        private set
    var playbackQueueRemaining: List<String> = emptyList()
        private set
    var pausedByLifecycle: Boolean = false
        private set
    var terminalPositionHandled: Boolean = false
        private set

    val hasActiveItem: Boolean get() = currentVideoFileName != null
    val isPlaying: Boolean get() = exoPlayer?.isPlaying == true

    private var completionFallbackVideoFileName: String? = null
    private var reportsSuppressed = false

    // ── Public API ──────────────────────────────────────────

    /**
     * Record a new playback request and ask the host for a surface matching [format].
     * Playback starts when the host delivers the surface via [onSurfaceReady].
     */
    fun beginPlayback(
        videoFileName: String,
        experienceId: String,
        format: VideoFormat,
        subtitlePreferences: SubtitlePreferences,
        introVideoFileNames: List<String>,
    ) {
        Log.i(TAG, "beginPlayback: $videoFileName format=$format queue=$introVideoFileNames")
        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        suppressReports { stopPlayerLocally() }

        currentVideoFileName = videoFileName
        currentExperienceId = experienceId
        currentVideoFormat = format
        currentSubtitlePreferences = subtitlePreferences
        playbackQueueRemaining = introVideoFileNames
        pausedByLifecycle = false
        terminalPositionHandled = false
        completionFallbackVideoFileName = null

        requestSurfaceForCurrentItem()
    }

    /**
     * Called by the host once the panel entity's surface is registered. Starts the
     * pending item (if any) exactly once per request. Stale surfaces for entities that
     * have since been destroyed must be filtered out by the host before calling this.
     */
    fun onSurfaceReady(surface: Surface) {
        currentSurface = surface
        if (!awaitingSurface) {
            Log.d(TAG, "Surface registered with no pending playback request")
            return
        }
        val videoFileName = currentVideoFileName
        if (videoFileName == null) {
            awaitingSurface = false
            return
        }
        awaitingSurface = false
        Log.i(TAG, "Surface registered — starting pending item $videoFileName")
        startPlaybackOnSurface(surface)
    }

    /** The host is about to destroy the panel entity; detach the decoder from its surface first. */
    fun onSurfaceLost() {
        if (currentSurface == null) return
        Log.i(TAG, "Video surface lost — detaching decoder")
        exoPlayer?.clearVideoSurface()
        currentSurface = null
    }

    fun stopPlayback() {
        Log.i(TAG, "stopPlayback()")
        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        suppressReports { stopPlayerLocally() }
        subtitleController.clearSubtitleOverlay()
        resetItemState()
    }

    fun pausePlayback(): Boolean {
        val player = exoPlayer ?: return false
        if (!hasActiveItem || !player.isPlaying) return false
        player.pause()
        updatePlaybackManagerState()
        return true
    }

    fun resumePlayback(): Boolean {
        val player = exoPlayer ?: return false
        if (!hasActiveItem || player.isPlaying || player.playbackState == Player.STATE_ENDED) return false
        pausedByLifecycle = false
        player.play()
        updatePlaybackManagerState()
        return true
    }

    /** Headset went to sleep while playing: pause and remember so resume can relaunch cleanly. */
    fun pauseForLifecycle() {
        val player = exoPlayer ?: return
        if (!hasActiveItem) return
        player.pause()
        pausedByLifecycle = true
        updatePlaybackManagerState()
    }

    fun release() {
        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        reportsSuppressed = true
        exoPlayer?.release()
        exoPlayer = null
        currentSurface = null
        awaitingSurface = false
        resetItemState()
    }

    // ── State reporting ─────────────────────────────────────

    fun updatePlaybackManagerState() {
        if (reportsSuppressed) return
        val player = exoPlayer ?: return
        if (!hasActiveItem) return
        val state = when (player.playbackState) {
            Player.STATE_BUFFERING -> PlaybackState.LOADING
            Player.STATE_ENDED -> PlaybackState.FINISHED
            Player.STATE_READY -> if (player.isPlaying || player.playWhenReady) PlaybackState.PLAYING else PlaybackState.PAUSED
            else -> return // STATE_IDLE: transient during stop/clear — never report it
        }
        report(player, state)
    }

    private fun report(player: ExoPlayer?, state: PlaybackState) {
        val positionSec = ((player?.currentPosition ?: 0L).coerceAtLeast(0L) / 1000).toInt()
        val durationSec = durationSecondsFor(player)
        playbackManager.updateFromUnifiedActivity(positionSec, durationSec, state, currentExperienceId, currentVideoFileName)
    }

    private fun durationSecondsFor(player: ExoPlayer?): Int {
        val durationMs = player?.duration ?: return 0
        return if (durationMs > 0L) (durationMs / 1000).toInt() else 0
    }

    private inline fun suppressReports(block: () -> Unit) {
        val previous = reportsSuppressed
        reportsSuppressed = true
        try {
            block()
        } finally {
            reportsSuppressed = previous
        }
    }

    // ── Playback start ──────────────────────────────────────

    private fun requestSurfaceForCurrentItem() {
        awaitingSurface = true
        runCatching { surfaceHost.requestVideoSurface(currentVideoFormat) }
            .onFailure { error ->
                Log.e(TAG, "Surface host failed to provide a surface for $currentVideoFormat", error)
                failCurrentItem(error.message ?: "Video surface unavailable")
            }
    }

    private fun startPlaybackOnSurface(surface: Surface) {
        val videoFileName = currentVideoFileName ?: run {
            Log.e(TAG, "No video file name set")
            return
        }

        val videoFile = MediaFiles.resolve(videoDir, videoFileName)
        if (videoFile?.isFile != true) {
            Log.e(TAG, "Video file missing or outside the media directory: $videoFileName")
            failCurrentItem("Video not found: $videoFileName")
            return
        }

        handler.removeCallbacks(positionUpdater)
        cancelCompletionFallback()
        subtitleController.resetForNewPlayback()
        terminalPositionHandled = false
        pausedByLifecycle = false

        val player = createPlayerIfNeeded()
        suppressReports {
            player.stop()
            player.clearMediaItems()
            player.setVideoSurface(surface)
            player.repeatMode = Player.REPEAT_MODE_OFF

            val preparedSubtitles = SubtitleResolver.preparePlayback(videoFileName, currentSubtitlePreferences)
            subtitleController.availableSidecars = preparedSubtitles.sidecars
            SubtitleTrackSelector.apply(player, currentSubtitlePreferences)
            player.setMediaItem(preparedSubtitles.mediaItem, 0L)
            player.playWhenReady = true
            player.prepare()
        }

        // Explicit LOADING push; subsequent transitions arrive via the listener.
        report(player, PlaybackState.LOADING)
        handler.post(positionUpdater)

        Log.i(TAG, "Playing video: $videoFileName with $currentVideoFormat remaining=$playbackQueueRemaining")
    }

    // ── Queue management ────────────────────────────────────

    /**
     * Advance to the next existing queue item. Reuses the current surface when the format
     * is unchanged; otherwise asks the host for a new panel and waits for its surface.
     * @return true if a next item was scheduled.
     */
    private fun playNextQueuedItemIfNeeded(): Boolean {
        val queue = ArrayDeque(playbackQueueRemaining)
        while (queue.isNotEmpty()) {
            val nextVideoFileName = queue.removeFirst()
            val nextVideoFile = MediaFiles.resolve(videoDir, nextVideoFileName)
            if (nextVideoFile?.isFile != true) {
                Log.w(TAG, "Queued item missing or invalid, skipping: $nextVideoFileName")
                continue
            }

            val nextFormat = videoFormatResolver.resolve(nextVideoFile).format
            val formatChanged = nextFormat != currentVideoFormat
            Log.i(TAG, "Advancing queue to $nextVideoFileName with $nextFormat (formatChanged=$formatChanged)")

            cancelCompletionFallback()
            handler.removeCallbacks(positionUpdater)
            currentVideoFileName = nextVideoFileName
            currentVideoFormat = nextFormat
            playbackQueueRemaining = queue.toList()
            terminalPositionHandled = false
            completionFallbackVideoFileName = null

            val surface = currentSurface
            if (!formatChanged && surface != null) {
                startPlaybackOnSurface(surface)
            } else {
                // Keep the dashboard in LOADING while the panel is rebuilt.
                report(exoPlayer, PlaybackState.LOADING)
                suppressReports { exoPlayer?.clearVideoSurface() }
                currentSurface = null
                requestSurfaceForCurrentItem()
            }
            return true
        }
        return false
    }

    // ── Completion / failure ────────────────────────────────

    private fun completeCurrentItem(reason: String) {
        if (terminalPositionHandled) return
        terminalPositionHandled = true
        Log.i(TAG, "Item complete ($reason): $currentVideoFileName")
        cancelCompletionFallback()
        handler.removeCallbacks(positionUpdater)
        subtitleController.clearSubtitleOverlay()

        if (playNextQueuedItemIfNeeded()) return

        // Natural end of the whole queue: publish FINISHED once, then quiesce the
        // player without letting its STATE_IDLE echo back as PAUSED.
        report(exoPlayer, PlaybackState.FINISHED)
        suppressReports { stopPlayerLocally() }
        resetItemState()
        onPlaybackFinished()
    }

    private fun failCurrentItem(message: String) {
        Log.e(TAG, "Playback failed: $message")
        cancelCompletionFallback()
        handler.removeCallbacks(positionUpdater)
        subtitleController.clearSubtitleOverlay()
        awaitingSurface = false
        onError(message)
        suppressReports { stopPlayerLocally() }
        resetItemState()
        onPlaybackFinished()
    }

    private fun stopPlayerLocally() {
        exoPlayer?.let { player ->
            player.stop()
            player.clearMediaItems()
        }
    }

    private fun resetItemState() {
        currentVideoFileName = null
        currentExperienceId = null
        playbackQueueRemaining = emptyList()
        pausedByLifecycle = false
        terminalPositionHandled = false
        awaitingSurface = false
        completionFallbackVideoFileName = null
        currentVideoFormat = VideoFormat.FLAT_2D
    }

    // ── Position updater ────────────────────────────────────

    private val positionUpdater = object : Runnable {
        override fun run() {
            val player = exoPlayer ?: return
            if (!hasActiveItem) return
            if (
                !terminalPositionHandled &&
                player.duration > 0L &&
                player.currentPosition >= player.duration + END_OF_ITEM_GRACE_MS
            ) {
                Log.i(TAG, "Playback position passed duration without ended callback; forcing completion")
                completeCurrentItem("position past duration")
                return
            }

            updatePlaybackManagerState()
            subtitleController.updateSidecarSubtitleOverlay(player.currentPosition)
            handler.postDelayed(this, POSITION_UPDATE_INTERVAL_MS)
        }
    }

    // ── Completion fallback ─────────────────────────────────

    private val completionFallbackRunnable = Runnable {
        if (exoPlayer == null || !hasActiveItem || terminalPositionHandled) return@Runnable
        Log.i(TAG, "Timed completion fallback fired for $currentVideoFileName")
        completeCurrentItem("timed fallback")
    }

    private fun scheduleCompletionFallbackIfNeeded(player: ExoPlayer) {
        val durationMs = player.duration
        val videoFileName = currentVideoFileName
        if (durationMs <= 0L || terminalPositionHandled || videoFileName.isNullOrBlank()) return
        if (completionFallbackVideoFileName == videoFileName) return

        completionFallbackVideoFileName = videoFileName
        val delayMs = durationMs + COMPLETION_FALLBACK_SLACK_MS
        Log.i(TAG, "Scheduling completion fallback for $videoFileName in ${delayMs}ms")
        handler.postDelayed(completionFallbackRunnable, delayMs)
    }

    private fun cancelCompletionFallback() {
        handler.removeCallbacks(completionFallbackRunnable)
        completionFallbackVideoFileName = null
    }

    // ── Player creation ─────────────────────────────────────

    private fun createPlayerIfNeeded(): ExoPlayer {
        exoPlayer?.let { return it }
        val renderersFactory = DefaultRenderersFactory(context).setEnableDecoderFallback(true)
        return ExoPlayer.Builder(context, renderersFactory).build().also { player ->
            exoPlayer = player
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
                    if (reportsSuppressed || !hasActiveItem) return
                    scheduleCompletionFallbackIfNeeded(player)
                    if (playbackState == Player.STATE_ENDED) {
                        completeCurrentItem("ended")
                        return
                    }
                    updatePlaybackManagerState()
                }

                override fun onIsPlayingChanged(isPlaying: Boolean) {
                    if (reportsSuppressed || !hasActiveItem) return
                    scheduleCompletionFallbackIfNeeded(player)
                    updatePlaybackManagerState()
                }

                override fun onPlayerError(error: PlaybackException) {
                    if (reportsSuppressed) return
                    Log.e(TAG, "Player error: ${error.message}", error)
                    failCurrentItem(error.message ?: "Unknown playback error")
                }
            })
        }
    }
}
