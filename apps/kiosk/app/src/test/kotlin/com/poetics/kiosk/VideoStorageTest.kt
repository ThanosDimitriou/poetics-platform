package com.poetics.kiosk

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File

/**
 * Tests for [VideoStorage.resolve] — which folder Kiosk reads videos from.
 *
 * Pure JVM: only the selection rule is tested; [VideoStorage.hasLegacyAccess]
 * needs the Android SDK and is passed in as a flag here.
 */
class VideoStorageTest {

    @TempDir
    lateinit var tempDir: File

    private lateinit var primary: File
    private lateinit var legacy: File

    @BeforeEach
    fun setUp() {
        primary = File(tempDir, "Android/media/com.poetics.kiosk").apply { mkdirs() }
        legacy = File(tempDir, "PoeticsVideos").apply { mkdirs() }
    }

    @Test
    fun `primary folder wins when it holds videos`() {
        File(primary, "film_360.mp4").createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, legacy, legacyReadable = true))
    }

    @Test
    fun `legacy folder is used when primary is empty and access is granted`() {
        File(legacy, "old.mp4").createNewFile()
        assertEquals(legacy, VideoStorage.resolve(primary, legacy, legacyReadable = true))
    }

    @Test
    fun `legacy folder is ignored without all-files access`() {
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, legacy, legacyReadable = false))
    }

    @Test
    fun `primary is the default when neither folder has videos`() {
        File(primary, "film.srt").createNewFile()
        File(legacy, "notes.txt").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, legacy, legacyReadable = true))
    }

    @Test
    fun `primary is the default when folders do not exist`() {
        val missingPrimary = File(tempDir, "missing-primary")
        val missingLegacy = File(tempDir, "missing-legacy")
        assertEquals(missingPrimary, VideoStorage.resolve(missingPrimary, missingLegacy, legacyReadable = true))
    }

    @Test
    fun `an intro alone counts as content for the primary folder`() {
        File(primary, Constants.INTRO_VIDEO_NAME).createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, legacy, legacyReadable = true))
    }

    @Test
    fun `video extensions are matched case-insensitively`() {
        File(primary, "FILM.MKV").createNewFile()
        File(legacy, "old.mp4").createNewFile()
        assertEquals(primary, VideoStorage.resolve(primary, legacy, legacyReadable = true))
    }
}
