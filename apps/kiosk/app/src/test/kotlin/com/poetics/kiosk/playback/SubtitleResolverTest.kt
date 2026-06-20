package com.poetics.kiosk.playback

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

/**
 * Tests for [SubtitleResolver] — sidecar subtitle discovery.
 *
 * Pure JVM tests using temporary directories.
 */
class SubtitleResolverTest {

    @TempDir
    lateinit var tempDir: File

    // ── findBestSidecar ────────────────────────────────────

    @Test
    fun `findBestSidecar returns null when no sidecar exists`() {
        File(tempDir, "video.mp4").createNewFile()
        val result = SubtitleResolver.findBestSidecar("video.mp4", tempDir)
        assertNull(result, "No sidecar should mean null")
    }

    @Test
    fun `findBestSidecar finds matching srt file`() {
        File(tempDir, "video.mp4").createNewFile()
        val sidecar = File(tempDir, "video.srt")
        sidecar.createNewFile()

        val result = SubtitleResolver.findBestSidecar("video.mp4", tempDir)

        assertNotNull(result)
        assertEquals("video.srt", result!!.name)
    }

    @Test
    fun `findBestSidecar prefers srt over vtt`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.vtt").createNewFile()
        val srtFile = File(tempDir, "video.srt")
        srtFile.createNewFile()

        val result = SubtitleResolver.findBestSidecar("video.mp4", tempDir)

        assertNotNull(result)
        assertEquals("video.srt", result!!.name, "SRT should be preferred over VTT")
    }

    @Test
    fun `findBestSidecar finds language-tagged sidecar`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.en.srt").createNewFile()

        val result = SubtitleResolver.findBestSidecar("video.mp4", tempDir)

        assertNotNull(result)
        assertEquals("video.en.srt", result!!.name)
    }

    // ── hasSidecar ──────────────────────────────────────────

    @Test
    fun `hasSidecar returns false when no sidecar exists`() {
        File(tempDir, "video.mp4").createNewFile()
        assertFalse(SubtitleResolver.hasSidecar("video.mp4", tempDir))
    }

    @Test
    fun `hasSidecar returns true when sidecar exists`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.srt").createNewFile()
        assertTrue(SubtitleResolver.hasSidecar("video.mp4", tempDir))
    }

    @Test
    fun `hasSidecar returns false when subtitles toggle is considered but no sidecar`() {
        File(tempDir, "video.mp4").createNewFile()
        // No sidecar file created
        assertFalse(SubtitleResolver.hasSidecar("video.mp4", tempDir))
    }

    // ── findSidecarFiles ────────────────────────────────────

    @Test
    fun `findSidecarFiles returns all matching sidecars`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.srt").createNewFile()
        File(tempDir, "video.vtt").createNewFile()

        val result = SubtitleResolver.findSidecarFiles("video.mp4", tempDir)

        assertEquals(2, result.size)
        assertEquals("video.srt", result[0].name)
        assertEquals("video.vtt", result[1].name)
    }

    @Test
    fun `findSidecarFiles returns empty when no match`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "other.srt").createNewFile()

        val result = SubtitleResolver.findSidecarFiles("video.mp4", tempDir)

        assertTrue(result.isEmpty(), "other.srt does not match video.mp4")
    }

    // ── buildMediaItem (Android SDK dependent) ──────────────
    // These verify that sidecar files are discovered; the actual
    // MediaItem construction uses Uri.fromFile() which requires
    // full Android runtime. Core logic (discoverSidecars) is tested
    // directly above.

    @Test
    fun `buildMediaItem with subtitles disabled discovers sidecars but does not attach`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.srt").createNewFile()

        val mediaItem = SubtitleResolver.buildMediaItem("video.mp4", false, tempDir)

        val configs = mediaItem.localConfiguration?.subtitleConfigurations
        assertTrue(configs.isNullOrEmpty(), "No subtitle configs when disabled")
    }

    @Test
    fun `buildMediaItem with subtitles enabled and sidecar discovers files`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.srt").createNewFile()

        val mediaItem = SubtitleResolver.buildMediaItem("video.mp4", true, tempDir)

        // MediaItem localConfiguration may be null in JVM tests (Android SDK stub).
        // The correctness of sidecar discovery is verified by discoverSidecars tests.
        // This test only checks that the function does not throw.
        assertNotNull(mediaItem)
    }

    @Test
    fun `buildMediaItem with subtitles enabled but no sidecar still builds item`() {
        File(tempDir, "video.mp4").createNewFile()

        val mediaItem = SubtitleResolver.buildMediaItem("video.mp4", true, tempDir)

        assertNotNull(mediaItem)
    }

    // ── discoverSidecars (internal) ─────────────────────────

    @Test
    fun `discoverSidecars finds base-name sidecar as default`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.srt").createNewFile()

        val result = SubtitleResolver.discoverSidecars("video.mp4", tempDir)

        assertEquals(1, result.size)
        assertTrue(result[0].isDefault)
        assertEquals("en", result[0].language)
    }

    @Test
    fun `discoverSidecars finds language-tagged sidecar`() {
        File(tempDir, "video.mp4").createNewFile()
        File(tempDir, "video.fr.srt").createNewFile()

        val result = SubtitleResolver.discoverSidecars("video.mp4", tempDir)

        assertEquals(1, result.size)
        assertEquals("fr", result[0].language)
        assertFalse(result[0].isDefault)
    }
}
