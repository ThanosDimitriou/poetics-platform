package com.poetics.kiosk.domain

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

/**
 * Tests for [KioskState] domain model.
 */
class KioskStateTest {

    @Test
    fun `default state is disarmed with no video`() {
        val state = KioskState()
        assertFalse(state.isArmed)
        assertNull(state.selectedVideo)
        assertFalse(state.subtitlesEnabled)
        assertFalse(state.canAutoPlay)
    }

    @Test
    fun `canAutoPlay is true when armed and video selected`() {
        val state = KioskState(
            isArmed = true,
            selectedVideo = "test.mp4",
        )
        assertTrue(state.canAutoPlay)
    }

    @Test
    fun `canAutoPlay is false when armed but no video`() {
        val state = KioskState(
            isArmed = true,
            selectedVideo = null,
        )
        assertFalse(state.canAutoPlay)
    }

    @Test
    fun `canAutoPlay is false when armed but video is blank`() {
        val state = KioskState(
            isArmed = true,
            selectedVideo = "  ",
        )
        assertFalse(state.canAutoPlay)
    }

    @Test
    fun `canAutoPlay is false when not armed even with video`() {
        val state = KioskState(
            isArmed = false,
            selectedVideo = "test.mp4",
        )
        assertFalse(state.canAutoPlay)
    }

    @Test
    fun `subtitlesEnabled is respected`() {
        val state = KioskState(
            isArmed = true,
            selectedVideo = "test.mp4",
            subtitlesEnabled = true,
        )
        assertTrue(state.subtitlesEnabled)
    }

    @Test
    fun `canAutoPlay is true with subtitles enabled`() {
        val state = KioskState(
            isArmed = true,
            selectedVideo = "test.mp4",
            subtitlesEnabled = true,
        )
        assertTrue(state.canAutoPlay)
    }
}
