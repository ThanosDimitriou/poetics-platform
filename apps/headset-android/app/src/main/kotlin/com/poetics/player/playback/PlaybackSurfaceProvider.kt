package com.poetics.player.playback

import com.poetics.player.network.models.SubtitlePreferences

/**
 * In-process playback host contract implemented by `UnifiedActivity`.
 *
 * When a provider is registered on [PlaybackManager.surfaceProvider], the manager
 * routes every launch/stop/pause/resume through it instead of the legacy
 * multi-process path (embedded ExoPlayer for flat media + `ImmersivePlaybackActivity`
 * with the `VrPlaybackBridge` file protocol for immersive media). The host owns
 * ExoPlayer and pushes state back via [PlaybackManager.updateFromUnifiedActivity]
 * and [PlaybackManager.reportError].
 *
 * All calls happen on the main thread.
 */
interface PlaybackSurfaceProvider {
    /**
     * Begin playing [videoFileName] (already validated to exist in the media directory).
     * [introVideoFileNames] are the remaining queue items to play after it.
     * Implementations must tolerate the render surface not being available yet and
     * start playback once the surface is registered.
     */
    fun startPlayback(
        videoFileName: String,
        experienceId: String,
        format: VideoFormat,
        subtitlePreferences: SubtitlePreferences = SubtitlePreferences(),
        introVideoFileNames: List<String> = emptyList(),
    )

    /** Stop playback and release the media item (but keep the host alive). */
    fun stopPlayback()

    /** @return true if a playing item was paused. */
    fun pausePlayback(): Boolean

    /** @return true if a paused item was resumed. */
    fun resumePlayback(): Boolean
}
