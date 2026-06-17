package com.poetics.player.playback

import android.content.Context
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.exoplayer.ExoPlayer
import com.poetics.player.realtime.PlaybackStateSource
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.UUID
import java.util.concurrent.atomic.AtomicLong

enum class PlaybackState(val wireValue: String) {
    IDLE("idle"),
    LOADING("loading"),
    PLAYING("playing"),
    PAUSED("paused"),
    FINISHED("finished"),
    ERROR("error")
}

class PlaybackManager(context: Context) : PlaybackStateSource {
    private val player = ExoPlayer.Builder(context).build()
    private val _playbackState = MutableStateFlow(PlaybackState.IDLE)
    private val _positionSeconds = MutableStateFlow(0)
    private val _durationSeconds = MutableStateFlow(0)
    private val _positionMs = MutableStateFlow(0L)
    private val _durationMs = MutableStateFlow(0L)
    private val _currentExperienceId = MutableStateFlow<String?>(null)
    private val telemetrySequence = AtomicLong(0L)

    override val playbackState: StateFlow<PlaybackState> = _playbackState.asStateFlow()
    override val positionSeconds: StateFlow<Int> = _positionSeconds.asStateFlow()
    override val durationSeconds: StateFlow<Int> = _durationSeconds.asStateFlow()
    override val positionMs: StateFlow<Long> = _positionMs.asStateFlow()
    override val durationMs: StateFlow<Long> = _durationMs.asStateFlow()
    override val currentExperienceId: StateFlow<String?> = _currentExperienceId.asStateFlow()
    override val bootId: String = UUID.randomUUID().toString()

    init {
        player.addListener(object : Player.Listener {
            override fun onPlaybackStateChanged(state: Int) {
                _playbackState.value = when (state) {
                    Player.STATE_BUFFERING -> PlaybackState.LOADING
                    Player.STATE_READY -> if (player.isPlaying) PlaybackState.PLAYING else PlaybackState.PAUSED
                    Player.STATE_ENDED -> PlaybackState.FINISHED
                    else -> PlaybackState.IDLE
                }
                updatePosition()
            }

            override fun onIsPlayingChanged(isPlaying: Boolean) {
                _playbackState.value = if (isPlaying) PlaybackState.PLAYING else PlaybackState.PAUSED
                updatePosition()
            }
        })
    }

    fun launch(mediaUrl: String, experienceId: String?) {
        _currentExperienceId.value = experienceId
        _playbackState.value = PlaybackState.LOADING
        player.setMediaItem(MediaItem.fromUri(mediaUrl))
        player.prepare()
        player.playWhenReady = true
    }

    fun pause() {
        player.pause()
        _playbackState.value = PlaybackState.PAUSED
    }

    fun stop() {
        player.stop()
        _currentExperienceId.value = null
        _positionSeconds.value = 0
        _durationSeconds.value = 0
        _positionMs.value = 0L
        _durationMs.value = 0L
        _playbackState.value = PlaybackState.IDLE
    }

    override fun updatePosition() {
        val currentPositionMs = player.currentPosition.coerceAtLeast(0L)
        val resolvedDurationMs = (player.duration.takeIf { it > 0 } ?: 0L).coerceAtLeast(0L)
        _positionMs.value = currentPositionMs
        _durationMs.value = resolvedDurationMs
        _positionSeconds.value = (currentPositionMs / 1000L).toInt().coerceAtLeast(0)
        _durationSeconds.value = (resolvedDurationMs / 1000L).toInt().coerceAtLeast(0)
    }

    override fun nextTelemetrySeq(): Long = telemetrySequence.incrementAndGet()

    override fun reportableSubtitleTracks(): List<String> = emptyList()
}