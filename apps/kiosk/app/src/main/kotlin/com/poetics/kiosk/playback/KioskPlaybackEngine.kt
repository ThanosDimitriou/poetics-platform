package com.poetics.kiosk.playback

import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.util.Log
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.poetics.kiosk.Constants
import com.poetics.kiosk.VideoStorage
import com.poetics.kiosk.data.PlaybackAnalyticsStore
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File

/**
 * Kiosk playback engine — handles both flat (in-process ExoPlayer) and
 * 360°/immersive (launches KioskSpatialPlaybackActivity via Meta Spatial SDK).
 *
 * Video format is auto-detected from filename and dimensions.
 *   - Contains "_360" in name → 360°
 *   - Square high-resolution (≥3000×3000) → 360° top-bottom
 *   - 2:1 aspect ratio (≥1800×900) → 360° mono
 *   - Everything else → flat (uses in-process ExoPlayer + PlayerView)
 */
class KioskPlaybackEngine(
    private val context: Context,
    private val videoDirOverride: File? = null,
    private val analyticsStore: PlaybackAnalyticsStore? = null,
) {
    private val appContext = context.applicationContext

    /** Folder resolved on each use, so newly pushed files are picked up. */
    private val videoDir: File get() = videoDirOverride ?: VideoStorage.videoDir()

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

    /** True when a 360° video is playing in the spatial activity. */
    private val _isSpatialPlaying = MutableStateFlow(false)
    val isSpatialPlaying: StateFlow<Boolean> = _isSpatialPlaying.asStateFlow()

    /** Detected format of the currently playing/loaded video. */
    private val _currentVideoFormat = MutableStateFlow(VideoFormat.FLAT_2D)
    val currentVideoFormat: StateFlow<VideoFormat> = _currentVideoFormat.asStateFlow()

    /**
     * Set when the spatial activity was left on purpose (volume combo). Read and cleared
     * by MainActivity, which disarms only in that case; any other spatial exit keeps the kiosk armed.
     */
    @Volatile
    var adminExitPending: Boolean = false

    /**
     * Set when the spatial activity was recreated by the system after its process died
     * (e.g. killed for memory) and handed control back. MainActivity then starts a fresh
     * player at once instead of waiting for the next wake.
     */
    @Volatile
    var relaunchPending: Boolean = false

    /** Set when the spatial player closed after a failure (missing file, player error). */
    @Volatile
    var playerFailedPending: Boolean = false

    /** elapsedRealtime() of the last spatial launch; 0 if none. */
    @Volatile
    var spatialLaunchedAt: Long = 0L
        private set

    /** Film last handed to the spatial activity; a running player is reused only for the same film. */
    private var lastSpatialVideoFileName: String? = null

    /**
     * True if a KioskSpatialPlaybackActivity (in the :vr process) is still alive.
     * appTasks reads the Recents list, which leaves out the player (excludeFromRecents),
     * so the live task list (getRunningTasks, still allowed for the app's own tasks) is checked too.
     */
    @Suppress("DEPRECATION")
    fun isSpatialPlayerAlive(): Boolean {
        val am = appContext.getSystemService(ActivityManager::class.java) ?: return false
        val name = KioskSpatialPlaybackActivity::class.java.name
        val inRunning = runCatching {
            am.getRunningTasks(20).any { it.baseActivity?.className == name || it.topActivity?.className == name }
        }.getOrDefault(false)
        val inAppTasks = am.appTasks.any { task ->
            // taskInfo throws if the task disappeared between listing and reading it.
            runCatching {
                val info = task.taskInfo
                info.baseActivity?.className == name || info.topActivity?.className == name
            }.getOrDefault(false)
        }
        Log.i(TAG, "Spatial player alive check: runningTasks=$inRunning appTasks=$inAppTasks")
        return inRunning || inAppTasks
    }

    /** True if [videoFileName] can be read from the active video folder right now. */
    fun hasVideoFile(videoFileName: String): Boolean = File(videoDir, videoFileName).exists()

    // ── Player (flat only) ──────────────────────────────────

    private var player: ExoPlayer? = null
    private var subtitlesEnabled: Boolean = false    // Manual flat transition state (mirrors the spatial single-item approach)
    private var introPlayedFlat: Boolean = true
    private var countedCurrentFlatRun: Boolean = false
    private var pendingMainFile: File? = null
    private var pendingMainFileName: String? = null
    private var pendingSubtitlesEnabled: Boolean = false
    /**
     * Start playing a video file from the active video folder (see VideoStorage).
     *
     * Auto-detects video format:
     *   - Flat → in-process ExoPlayer with PlayerView
     *   - 360°/immersive → launches KioskSpatialPlaybackActivity
     *
     * @param videoFileName e.g. "echoes_of_the_deep.mp4"
     * @param enableSubtitles whether to attach sidecar subtitle files
     * @return true if playback started, false if the file was not found
     */
    fun play(videoFileName: String, enableSubtitles: Boolean = false, enableIntro: Boolean = false): Boolean {
        Log.i(TAG, "play() videoFileName=$videoFileName subtitles=$enableSubtitles intro=$enableIntro")
        subtitlesEnabled = enableSubtitles

        val videoFile = File(videoDir, videoFileName)
        if (!videoFile.exists()) {
            Log.e(TAG, "Video not found: $videoFileName")
            _errorMessage.value = "Video not found: $videoFileName"
            _playbackState.value = PlaybackState.ERROR
            return false
        }

        // Check if intro is enabled and the file exists
        val introFile = if (enableIntro) {
            val f = File(videoDir, Constants.INTRO_VIDEO_NAME)
            if (f.exists()) f else null
        } else null

        // Detect video format (use main video format; intro plays in same mode)
        val format = VideoFormat.fromFile(videoFile)
        _currentVideoFormat.value = format
        Log.i(TAG, "Detected format: $format (usesImmersive=${format.usesImmersive}) intro=${introFile?.name}")

        if (format.usesImmersive) {
            return launchSpatialPlayback(videoFile, format, enableSubtitles, introFile?.name)
        }

        return startFlatPlayback(videoFile, videoFileName, enableSubtitles, introFile)
    }

    /**
     * Launch the spatial (360°) playback activity.
     */
    private fun launchSpatialPlayback(
        videoFile: File,
        format: VideoFormat,
        enableSubtitles: Boolean,
        introFileName: String? = null,
    ): Boolean {
        val videoFileName = videoFile.name
        Log.i(TAG, "Launching spatial playback for $videoFileName intro=$introFileName")
        stopInternal()

        val intent = Intent(appContext, KioskSpatialPlaybackActivity::class.java).apply {
            putExtra(KioskSpatialPlaybackActivity.EXTRA_VIDEO_FILE_NAME, videoFileName)
            putExtra(KioskSpatialPlaybackActivity.EXTRA_VIDEO_DIR, videoFile.parentFile?.absolutePath)
            putExtra(KioskSpatialPlaybackActivity.EXTRA_PROJECTION, format.projection.name)
            putExtra(KioskSpatialPlaybackActivity.EXTRA_STEREO_MODE, format.stereoMode.name)
            putExtra(KioskSpatialPlaybackActivity.EXTRA_SUBTITLES_ENABLED, enableSubtitles)
            putExtra(KioskSpatialPlaybackActivity.EXTRA_LAUNCH_ELAPSED, android.os.SystemClock.elapsedRealtime())
            if (introFileName != null) {
                putExtra(KioskSpatialPlaybackActivity.EXTRA_INTRO_VIDEO_FILE_NAME, introFileName)
            }
            // If a 360° player is still alive (e.g. the kiosk window got focus again during a
            // wake), bring that player back instead of restarting it. Restarting clears the task
            // and opens a second Spatial SDK session in the same :vr process while the old one
            // still holds the display: sound plays but the video stays hidden (passthrough).
            // The running player restarts the film itself on resume.
            // A null last film means this process restarted (e.g. killed during a long sleep);
            // the lingering player can only be showing the armed film then.
            val sameFilm = lastSpatialVideoFileName == null || lastSpatialVideoFileName == videoFileName
            if (sameFilm && isSpatialPlayerAlive()) {
                Log.i(TAG, "Spatial player still running — bringing it to front instead of restarting")
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
            } else {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TASK)
            }
        }

        lastSpatialVideoFileName = videoFileName
        _currentVideoFileName.value = videoFileName
        _playbackState.value = PlaybackState.LOADING
        _isSpatialPlaying.value = true
        _errorMessage.value = null
        spatialLaunchedAt = android.os.SystemClock.elapsedRealtime()

        appContext.startActivity(intent)
        return true
    }

    /**
     * Start flat video playback using in-process ExoPlayer.
     */
    private fun startFlatPlayback(
        videoFile: File,
        videoFileName: String,
        enableSubtitles: Boolean,
        introFile: File? = null,
    ): Boolean {
        stopInternal()

        val exo = player ?: ExoPlayer.Builder(appContext).build().also {
            player = it
            attachListener(it)
        }

        val hasIntro = introFile != null && introFile.exists()
        countedCurrentFlatRun = false
        if (hasIntro) {
            // Load intro only — main is queued manually so intro never replays on loop
            introPlayedFlat = false
            pendingMainFile = videoFile
            pendingMainFileName = videoFileName
            pendingSubtitlesEnabled = enableSubtitles
            exo.repeatMode = Player.REPEAT_MODE_OFF
            exo.setMediaItem(MediaItem.fromUri(android.net.Uri.fromFile(introFile)), 0L)
        } else {
            introPlayedFlat = true
            pendingMainFile = null
            pendingMainFileName = null
            pendingSubtitlesEnabled = enableSubtitles
            exo.repeatMode = Player.REPEAT_MODE_OFF
            exo.setMediaItem(SubtitleResolver.buildMediaItem(videoFileName, enableSubtitles, videoDir), 0L)
        }
        exo.playWhenReady = true
        exo.prepare()

        _currentVideoFileName.value = videoFileName
        _playbackState.value = PlaybackState.LOADING
        _isSpatialPlaying.value = false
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
        _isSpatialPlaying.value = false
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
        _isSpatialPlaying.value = false
    }

    /** Whether the player is currently playing (flat). */
    fun isPlaying(): Boolean = player?.isPlaying == true

    /** Expose the ExoPlayer instance for UI binding (PlayerView). */
    fun getPlayer(): ExoPlayer? = player

    /**
     * True if we just returned from a spatial (360°) playback session.
     * Used by [KioskContent] to skip auto-play after the spatial activity finishes.
     * This flag is cleared after one read.
     */
    fun justReturnedFromSpatial(): Boolean {
        val wasSpatial = _isSpatialPlaying.value
        if (wasSpatial) {
            _isSpatialPlaying.value = false
            _playbackState.value = PlaybackState.IDLE
            _currentVideoFileName.value = null
        }
        return wasSpatial
    }

    // ── Internal ────────────────────────────────────────────

    private fun stopInternal() {
        introPlayedFlat = true
        countedCurrentFlatRun = false
        pendingMainFile = null
        pendingMainFileName = null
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
                            if (introPlayedFlat && !countedCurrentFlatRun) {
                                _currentVideoFileName.value?.let { analyticsStore?.recordPlay(it) }
                                countedCurrentFlatRun = true
                            }
                        }
                    }
                    Player.STATE_ENDED -> {
                        if (!introPlayedFlat && pendingMainFile != null) {
                            // Intro ended — manually transition to main (intro won't replay on loop)
                            introPlayedFlat = true
                            countedCurrentFlatRun = false
                            val mainFile = pendingMainFile!!
                            val mainFileName = pendingMainFileName!!
                            val subEnabled = pendingSubtitlesEnabled
                            exo.stop()
                            exo.setMediaItem(
                                SubtitleResolver.buildMediaItem(mainFileName, subEnabled, mainFile.parentFile ?: videoDir),
                                0L,
                            )
                            exo.prepare()
                            exo.playWhenReady = true
                        } else {
                            Log.i(TAG, "Playback ended — stopping (no loop)")
                            exo.playWhenReady = false
                            exo.pause()
                            _playbackState.value = PlaybackState.FINISHED
                        }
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
