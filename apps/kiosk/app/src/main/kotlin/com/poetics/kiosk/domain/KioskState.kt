package com.poetics.kiosk.domain

/**
 * Immutable snapshot of the kiosk state at a point in time.
 */
data class KioskState(
    val isArmed: Boolean = false,
    val selectedVideo: String? = null,
    val subtitlesEnabled: Boolean = false,
    val introEnabled: Boolean = false,
) {
    /** Whether all conditions are met to begin auto-playback. */
    val canAutoPlay: Boolean
        get() = isArmed && !selectedVideo.isNullOrBlank()
}
