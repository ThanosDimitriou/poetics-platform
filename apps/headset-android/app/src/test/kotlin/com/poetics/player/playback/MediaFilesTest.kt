package com.poetics.player.playback

import android.content.Context
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import java.io.File
import java.nio.file.Files
import java.nio.file.Path
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir

class MediaFilesTest {
    @TempDir lateinit var temp: Path

    private val invalid = listOf("", " ", ".", "..", "../outside.mp4", "sub/video.mp4",
        "/sdcard/outside.mp4", "C:\\outside.mp4", "..\\outside.mp4", "film\u0000.mp4", "film\n.mp4")

    @Test
    fun `path syntax is rejected before filesystem metadata access`() {
        val unreadDirectory = mockk<File>()
        for (name in invalid) {
            assertFalse(MediaFiles.isValidName(name), name)
            assertNull(MediaFiles.resolve(unreadDirectory, name), name)
        }
        verify(exactly = 0) { unreadDirectory.canonicalFile }
    }

    @Test
    fun `ordinary Unicode spaces and embedded dots are preserved`() {
        for (name in listOf("Γένεσις 360°.mp4", "映像_日本語.webm", "مرحبا بالعالم.mkv", "e\u0301chos 🎬.mp4", "scene..v2.mp4")) {
            temp.resolve(name).toFile().writeText("fixture")
            val file = requireNotNull(MediaFiles.resolve(temp.toFile(), name))
            assertEquals(name, file.name)
            assertTrue(file.isFile)
        }
    }

    @Test
    fun `symlink cannot escape through video or subtitle discovery`() {
        val media = Files.createDirectory(temp.resolve("media"))
        val outside = Files.write(temp.resolve("outside.mp4"), "outside".toByteArray())
        Files.createSymbolicLink(media.resolve("alias.mp4"), outside)
        Files.createSymbolicLink(media.resolve("sample.srt"), outside)
        assertNull(MediaFiles.resolve(media.toFile(), "alias.mp4"))
        assertTrue(SubtitleResolver.listVideoFiles(media.toFile()).isEmpty())
        assertTrue(SubtitleResolver.discoverSidecars("sample.mp4", media.toFile()).isEmpty())
    }

    @Test
    fun `unsafe main and intro names cannot access media or close the lobby`() {
        val context = mockk<Context>(relaxed = true)
        every { context.applicationContext } returns context
        val directory = mockk<File>()
        val formats = mockk<VideoFormatResolver>()
        val player = PlaybackManager(context, directory, formats)
        for (name in invalid) {
            assertFalse(player.play(name, "exp"))
            assertFalse(player.play("valid.mp4", "exp", introVideoFileNames = listOf(name)))
            assertTrue(player.reportableSubtitleTracks(name).isEmpty())
        }
        verify(exactly = 0) { directory.canonicalFile }
        verify(exactly = 0) { context.filesDir }
        verify(exactly = 0) { formats.resolve(any()) }
    }

    @Test
    fun `URI and sidecar helpers reject invalid names before file access`() {
        val directory = mockk<File>()
        for (name in invalid) {
            assertTrue(SubtitleResolver.discoverSidecars(name, directory).isEmpty())
            assertThrows(IllegalArgumentException::class.java) { SubtitleResolver.videoUri(name, directory) }
            assertFalse(SubtitleResolver.videoExists(name))
        }
        verify(exactly = 0) { directory.canonicalFile }
    }

    @Test
    fun `fallback rewriting cannot turn a safe basename into parent traversal`() {
        val context = mockk<Context>(relaxed = true)
        every { context.applicationContext } returns context
        every { context.filesDir } returns Files.createDirectory(temp.resolve("private")).toFile()
        val directory = Files.createDirectory(temp.resolve("media")).toFile()
        val formats = mockk<VideoFormatResolver>()
        val player = PlaybackManager(context, directory, formats)
        assertFalse(player.play(".._360", "exp"))
        verify(exactly = 0) { formats.resolve(any()) }
    }
}
