package com.poetics.player.playback

import android.net.Uri
import androidx.media3.common.C
import com.poetics.player.network.models.SubtitlePreferences
import java.nio.file.Files
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import io.mockk.every
import io.mockk.mockk

class SubtitleResolverTest {

    @Test
    fun `srt sidecar is preferred over vtt`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-srt").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        Files.createFile(videoDir.toPath().resolve("sample.srt"))
        Files.createFile(videoDir.toPath().resolve("sample.vtt"))

        val subtitle = SubtitleResolver.findSidecar("sample.mp4", videoDir)

        assertEquals("application/x-subrip", subtitle?.mimeType)
        assertEquals("en", subtitle?.language)
        assertEquals(C.SELECTION_FLAG_DEFAULT, subtitle?.selectionFlags)
    }

    @Test
    fun `vtt sidecar is used when srt is absent`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-vtt").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        Files.createFile(videoDir.toPath().resolve("sample.vtt"))

        val subtitle = SubtitleResolver.findSidecar("sample.mp4", videoDir)

        assertEquals("text/vtt", subtitle?.mimeType)
        assertEquals("en", subtitle?.language)
        assertEquals(C.SELECTION_FLAG_DEFAULT, subtitle?.selectionFlags)
    }

    @Test
    fun `no subtitle configuration is added without sidecar`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-none").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        val videoUri = mockk<Uri>()
        every { videoUri.toString() } returns videoDir.toPath().resolve("sample.mp4").toUri().toString()

        val mediaItem = SubtitleResolver.mediaItemForVideo("sample.mp4", videoDir, videoUri)

        assertEquals(videoDir.toPath().resolve("sample.mp4").toUri().toString(), mediaItem.localConfiguration?.uri.toString())
        assertTrue(mediaItem.localConfiguration?.subtitleConfigurations.isNullOrEmpty())
    }

    @Test
    fun `media item includes srt subtitle configuration`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-media-srt").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        Files.write(
            videoDir.toPath().resolve("sample.srt"),
            "1\n00:00:00,000 --> 00:00:01,000\nHello\n".toByteArray(),
        )
        val videoUri = mockk<Uri>()
        every { videoUri.toString() } returns videoDir.toPath().resolve("sample.mp4").toUri().toString()

        val mediaItem = SubtitleResolver.mediaItemForVideo("sample.mp4", videoDir, videoUri)
        val subtitle = mediaItem.localConfiguration?.subtitleConfigurations?.single()

        assertEquals(videoDir.toPath().resolve("sample.mp4").toUri().toString(), mediaItem.localConfiguration?.uri.toString())
        assertEquals("application/x-subrip", subtitle?.mimeType)
        assertEquals("en", subtitle?.language)
        assertEquals(C.SELECTION_FLAG_DEFAULT, subtitle?.selectionFlags)
    }

    @Test
    fun `media item includes vtt subtitle configuration`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-media-vtt").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        Files.write(
            videoDir.toPath().resolve("sample.vtt"),
            "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nHello\n".toByteArray(),
        )
        val videoUri = mockk<Uri>()
        every { videoUri.toString() } returns videoDir.toPath().resolve("sample.mp4").toUri().toString()

        val mediaItem = SubtitleResolver.mediaItemForVideo("sample.mp4", videoDir, videoUri)
        val subtitle = mediaItem.localConfiguration?.subtitleConfigurations?.single()

        assertEquals(videoDir.toPath().resolve("sample.mp4").toUri().toString(), mediaItem.localConfiguration?.uri.toString())
        assertEquals("text/vtt", subtitle?.mimeType)
        assertEquals("en", subtitle?.language)
        assertEquals(C.SELECTION_FLAG_DEFAULT, subtitle?.selectionFlags)
    }

    @Test
    fun `preparePlayback omits sidecars when subtitles are disabled`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-disabled").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        Files.createFile(videoDir.toPath().resolve("sample.en.srt"))
        val videoUri = mockk<Uri>()
        every { videoUri.toString() } returns videoDir.toPath().resolve("sample.mp4").toUri().toString()

        val prepared = SubtitleResolver.preparePlayback(
            "sample.mp4",
            SubtitlePreferences(enabled = false, language = "en"),
            videoDir,
            videoUri,
        )

        assertTrue(prepared.sidecars.isEmpty())
        assertTrue(prepared.mediaItem.localConfiguration?.subtitleConfigurations.isNullOrEmpty())
    }

    @Test
    fun `preparePlayback includes default and language sidecars when enabled`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-prepared").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        Files.createFile(videoDir.toPath().resolve("sample.srt"))
        Files.createFile(videoDir.toPath().resolve("sample.es.vtt"))
        val videoUri = mockk<Uri>()
        every { videoUri.toString() } returns videoDir.toPath().resolve("sample.mp4").toUri().toString()

        val prepared = SubtitleResolver.preparePlayback(
            "sample.mp4",
            SubtitlePreferences(enabled = true, language = "es"),
            videoDir,
            videoUri,
        )

        assertEquals(listOf("sample.srt", "sample.es.vtt"), prepared.sidecars.map { it.id })
        assertEquals(listOf("en", "es"), prepared.sidecars.map { it.language })
        assertEquals(2, prepared.mediaItem.localConfiguration?.subtitleConfigurations?.size)
        assertEquals(C.SELECTION_FLAG_DEFAULT, prepared.sidecars.first().selectionFlags)
    }

    @Test
    fun `reportable tracks for video are deduped and normalized`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-report-single").toFile()
        Files.createFile(videoDir.toPath().resolve("sample.mp4"))
        Files.createFile(videoDir.toPath().resolve("sample.srt"))
        Files.createFile(videoDir.toPath().resolve("sample.EN.vtt"))
        Files.createFile(videoDir.toPath().resolve("sample.es.srt"))

        val tracks = SubtitleResolver.reportableTracksForVideo("sample.mp4", videoDir)

        assertEquals(listOf("en", "es"), tracks)
    }

    @Test
    fun `reportable tracks across directory are unioned across videos`() {
        val videoDir = Files.createTempDirectory("subtitle-resolver-report-all").toFile()
        Files.createFile(videoDir.toPath().resolve("one.mp4"))
        Files.createFile(videoDir.toPath().resolve("two.mp4"))
        Files.createFile(videoDir.toPath().resolve("one.srt"))
        Files.createFile(videoDir.toPath().resolve("one.fr.vtt"))
        Files.createFile(videoDir.toPath().resolve("two.es.srt"))

        val tracks = SubtitleResolver.reportableTracks(videoDir)

        assertEquals(listOf("en", "fr", "es"), tracks)
    }
}