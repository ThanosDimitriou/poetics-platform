package com.poetics.kiosk

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

/**
 * Tests for [VideoStorage.resolve] — which folder Kiosk reads videos from.
 *
 * Pure JVM: only the selection rule is tested; [VideoStorage.hasAllFilesAccess]
 * needs the Android SDK and is passed in as a flag here.
 */
class VideoStorageTest {

    @TempDir
    lateinit var tempDir: File

    private lateinit var primary: File
    private lateinit var legacy: File
    private lateinit var managed: File
    private lateinit var download: File
    private lateinit var fallbacks: List<File>

    @BeforeEach
    fun setUp() {
        primary = File(tempDir, "Android/media/com.poetics.kiosk").apply { mkdirs() }
        legacy = File(tempDir, "PoeticsVideos").apply { mkdirs() }
        managed = File(tempDir, "Managed files").apply { mkdirs() }
        download = File(tempDir, "Download").apply { mkdirs() }
        fallbacks = listOf(managed, legacy, download)
    }

    @Test
    fun `primary folder wins when it holds videos`() {
        File(primary, "film_360.mp4").createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `legacy folder is used when primary is empty and access is granted`() {
        File(legacy, "old.mp4").createNewFile()
        assertEquals(legacy, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `legacy folder is ignored without all-files access`() {
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, false))
    }

    @Test
    fun `primary is the default when neither folder has videos`() {
        File(primary, "film.srt").createNewFile()
        File(legacy, "notes.txt").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `primary is the default when folders do not exist`() {
        val missingPrimary = File(tempDir, "missing-primary")
        val missingLegacy = File(tempDir, "missing-legacy")
        assertEquals(missingPrimary, VideoStorage.resolve(missingPrimary, listOf(missingLegacy), true))
    }

    @Test
    fun `an intro alone counts as content for the primary folder`() {
        File(primary, Constants.INTRO_VIDEO_NAME).createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `video extensions are matched case-insensitively`() {
        File(primary, "FILM.MKV").createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `managed files folder is used when primary is empty and access is granted`() {
        File(managed, "Genesis.mp4").createNewFile()
        assertEquals(managed, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `managed files folder is ignored without all-files access`() {
        File(managed, "Genesis.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, false))
    }

    @Test
    fun `managed files folder wins over the legacy folder`() {
        File(managed, "Genesis.mp4").createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(managed, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `legacy folder is used when managed files folder holds no videos`() {
        File(managed, "Genesis.srt").createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(legacy, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `primary still wins over the managed files folder`() {
        File(primary, "film_360.mp4").createNewFile()
        File(managed, "Genesis.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `download folder is used when nothing else holds videos and access is granted`() {
        File(download, "film.mp4").createNewFile()
        assertEquals(download, VideoStorage.resolve(primary, fallbacks, true))
    }

    @Test
    fun `download folder is ignored without all-files access`() {
        File(download, "film.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, fallbacks, false))
    }

    @Test
    fun `download folder is the last resort after managed files and legacy`() {
        File(download, "film.mp4").createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(legacy, VideoStorage.resolve(primary, fallbacks, true))
        File(managed, "Genesis.mp4").createNewFile()
        assertEquals(managed, VideoStorage.resolve(primary, fallbacks, true))
    }
}
