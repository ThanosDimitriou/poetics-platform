package com.poetics.player.playback

import android.content.Context
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import java.nio.file.Files
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Test

class PlaybackManagerCacheTest {

    @Test
    fun `missing file returns false before format resolution`() {
        val videoDir = Files.createTempDirectory("playback-manager-missing").toFile()
        val context = mockk<Context>(relaxed = true)
        every { context.applicationContext } returns context

        val resolver = mockk<VideoFormatResolver>(relaxed = true)
        val manager = PlaybackManager(context, videoDir, resolver)

        val started = manager.play("missing.mp4", "exp-1")

        assertFalse(started)
        assertEquals(PlaybackState.ERROR, manager.playbackState.value)
        assertEquals("Video not found: missing.mp4", manager.errorMessage.value)
        verify(exactly = 0) { resolver.resolve(any()) }
    }
}