package com.poetics.kiosk.playback

/** Tracks overlapping volume-key holds; key-repeat events retain the original press time. */
internal class AdminExitGesture(private val holdMs: Long = 3_000L) {
    private var upSince: Long? = null
    private var downSince: Long? = null

    fun update(volumeUp: Boolean, pressed: Boolean, nowMs: Long) {
        if (volumeUp) {
            upSince = if (pressed) upSince ?: nowMs else null
        } else {
            downSince = if (pressed) downSince ?: nowMs else null
        }
    }

    fun remainingHoldMs(nowMs: Long): Long? {
        val overlapStart = maxOf(upSince ?: return null, downSince ?: return null)
        return (holdMs - (nowMs - overlapStart)).coerceAtLeast(0)
    }

    fun reset() {
        upSince = null
        downSince = null
    }
}
