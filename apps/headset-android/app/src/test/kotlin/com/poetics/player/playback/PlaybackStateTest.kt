package com.poetics.player.playback

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

/**
 * Verify PlaybackState wireValue mapping matches the spec enum strings.
 * Foundation for all telemetry/presence/heartbeat payloads.
 */
class PlaybackStateTest {

    @Test
    fun `all wireValues match spec strings`() {
        assertEquals("idle", PlaybackState.IDLE.wireValue)
        assertEquals("loading", PlaybackState.LOADING.wireValue)
        assertEquals("playing", PlaybackState.PLAYING.wireValue)
        assertEquals("paused", PlaybackState.PAUSED.wireValue)
        assertEquals("finished", PlaybackState.FINISHED.wireValue)
        assertEquals("error", PlaybackState.ERROR.wireValue)
    }

    @Test
    fun `enum has exactly 6 values`() {
        assertEquals(6, PlaybackState.entries.size)
    }

    @Test
    fun `all wireValues are unique`() {
        val wireValues = PlaybackState.entries.map { it.wireValue }
        assertEquals(wireValues.size, wireValues.toSet().size, "wireValues should be unique")
    }
}
