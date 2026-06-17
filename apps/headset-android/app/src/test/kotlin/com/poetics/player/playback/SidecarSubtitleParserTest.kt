package com.poetics.player.playback

import java.nio.file.Files
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class SidecarSubtitleParserTest {

    @Test
    fun `parses srt cues from playback start`() {
        val subtitleFile = Files.createTempFile("everest", ".srt").toFile()
        subtitleFile.writeText(
            """
            1
            00:00:00,000 --> 00:00:10,000
            EVEREST SUBTITLE TEST

            2
            00:00:10,000 --> 00:00:20,000
            Second line
            """.trimIndent()
        )

        val cues = SidecarSubtitleParser.parse(subtitleFile)

        assertEquals(2, cues.size)
        assertEquals(TimedSubtitleCue(0L, 10_000L, "EVEREST SUBTITLE TEST"), cues[0])
        assertEquals(TimedSubtitleCue(10_000L, 20_000L, "Second line"), cues[1])
    }

    @Test
    fun `parses webvtt cues`() {
        val subtitleFile = Files.createTempFile("everest", ".vtt").toFile()
        subtitleFile.writeText(
            """
            WEBVTT

            00:00:00.000 --> 00:00:02.500
            First VTT line
            """.trimIndent()
        )

        val cues = SidecarSubtitleParser.parse(subtitleFile)

        assertEquals(listOf(TimedSubtitleCue(0L, 2_500L, "First VTT line")), cues)
    }

    @Test
    fun `wraps long subtitle lines for vr readability`() {
        val subtitleFile = Files.createTempFile("everest", ".srt").toFile()
        subtitleFile.writeText(
            """
            1
            00:00:00,000 --> 00:00:06,000
            The subtitle panel should sit low in your view, not close to your eyes.
            """.trimIndent()
        )

        val cues = SidecarSubtitleParser.parse(subtitleFile)

        assertEquals(
            TimedSubtitleCue(
                0L,
                6_000L,
                "The subtitle panel should sit low in\nyour view, not close to your eyes."
            ),
            cues.single()
        )
    }
}