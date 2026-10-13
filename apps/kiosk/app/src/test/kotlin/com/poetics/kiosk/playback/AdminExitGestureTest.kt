package com.poetics.kiosk.playback

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Test

class AdminExitGestureTest {
    @Test
    fun `both keys must overlap for three seconds`() {
        val gesture = AdminExitGesture()
        gesture.update(volumeUp = true, pressed = true, nowMs = 100)
        gesture.update(volumeUp = false, pressed = true, nowMs = 2_100)
        assertEquals(3_000L, gesture.remainingHoldMs(2_100))
        assertEquals(1_000L, gesture.remainingHoldMs(4_100))
        assertEquals(0L, gesture.remainingHoldMs(5_100))
    }

    @Test
    fun `repeat events do not restart hold timer`() {
        val gesture = AdminExitGesture()
        gesture.update(volumeUp = true, pressed = true, nowMs = 0)
        gesture.update(volumeUp = false, pressed = true, nowMs = 0)
        gesture.update(volumeUp = true, pressed = true, nowMs = 2_900)
        gesture.update(volumeUp = false, pressed = true, nowMs = 2_950)
        assertEquals(0L, gesture.remainingHoldMs(3_000))
    }

    @Test
    fun `release cancels pending exit and next press starts fresh overlap`() {
        val gesture = AdminExitGesture()
        gesture.update(volumeUp = true, pressed = true, nowMs = 0)
        gesture.update(volumeUp = false, pressed = true, nowMs = 100)
        gesture.update(volumeUp = true, pressed = false, nowMs = 2_999)
        assertNull(gesture.remainingHoldMs(5_000))
        gesture.update(volumeUp = true, pressed = true, nowMs = 5_000)
        assertEquals(3_000L, gesture.remainingHoldMs(5_000))
    }
}
