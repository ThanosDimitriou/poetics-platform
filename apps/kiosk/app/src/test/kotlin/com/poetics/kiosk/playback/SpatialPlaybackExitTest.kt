package com.poetics.kiosk.playback

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

class SpatialPlaybackExitTest {
    @TempDir
    lateinit var filesDir: File

    @Test
    fun `launch-time resumes cannot consume an exit until spatial process signals it`() {
        SpatialPlaybackExit.clear(filesDir)
        assertFalse(SpatialPlaybackExit.consume(filesDir))
        SpatialPlaybackExit.mark(filesDir)
        assertTrue(SpatialPlaybackExit.consume(filesDir))
        assertFalse(SpatialPlaybackExit.consume(filesDir))
    }

    @Test
    fun `new launch clears an exit left by a previous session`() {
        SpatialPlaybackExit.mark(filesDir)
        SpatialPlaybackExit.clear(filesDir)
        assertFalse(SpatialPlaybackExit.consume(filesDir))
    }
}
