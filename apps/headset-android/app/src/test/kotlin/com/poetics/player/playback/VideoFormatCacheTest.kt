package com.poetics.player.playback

import java.nio.file.Files
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class VideoFormatCacheTest {

    @Test
    fun `cache miss classifies once and stores the result`() {
        val workDir = Files.createTempDirectory("video-format-cache-miss").toFile()
        val cacheFile = workDir.toPath().resolve("video-format-cache.json").toFile()
        val videoFile = workDir.toPath().resolve("sample.mp4").toFile().also {
            it.writeText("video-one")
        }

        val cache = VideoFormatCache(cacheFile)
        var classifierCalls = 0

        val resolved = cache.resolve(videoFile) {
            classifierCalls += 1
            ResolvedVideoFormat(
                format = VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM),
                source = VideoFormatResolutionSource.FRESH_CLASSIFICATION,
            )
        }

        assertEquals(1, classifierCalls)
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM), resolved.format)
        assertEquals(VideoFormatResolutionSource.FRESH_CLASSIFICATION, resolved.source)
        assertTrue(cacheFile.exists())
        assertTrue(cacheFile.readText().contains("sample.mp4"))
    }

    @Test
    fun `cache hit reuses the previously stored format`() {
        val workDir = Files.createTempDirectory("video-format-cache-hit").toFile()
        val cacheFile = workDir.toPath().resolve("video-format-cache.json").toFile()
        val videoFile = workDir.toPath().resolve("sample.mp4").toFile().also {
            it.writeText("video-two")
        }

        val cache = VideoFormatCache(cacheFile)
        var classifierCalls = 0
        val firstFormat = VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.LEFT_RIGHT)

        val firstResolved = cache.resolve(videoFile) {
            classifierCalls += 1
            ResolvedVideoFormat(firstFormat, VideoFormatResolutionSource.FRESH_CLASSIFICATION)
        }

        val secondResolved = cache.resolve(videoFile) {
            classifierCalls += 1
            ResolvedVideoFormat(
                VideoFormat(VideoProjection.FLAT, VideoStereoMode.MONO),
                VideoFormatResolutionSource.FRESH_CLASSIFICATION,
            )
        }

        assertEquals(1, classifierCalls)
        assertEquals(firstFormat, firstResolved.format)
        assertEquals(firstFormat, secondResolved.format)
        assertEquals(VideoFormatResolutionSource.CACHE_HIT, secondResolved.source)
    }

    @Test
    fun `stale cache entry is invalidated when the file changes`() {
        val workDir = Files.createTempDirectory("video-format-cache-stale").toFile()
        val cacheFile = workDir.toPath().resolve("video-format-cache.json").toFile()
        val videoFile = workDir.toPath().resolve("sample.mp4").toFile().also {
            it.writeText("video-three")
        }

        val cache = VideoFormatCache(cacheFile)
        var classifierCalls = 0

        val firstFormat = VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.MONO)
        val secondFormat = VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.TOP_BOTTOM)

        cache.resolve(videoFile) {
            classifierCalls += 1
            ResolvedVideoFormat(firstFormat, VideoFormatResolutionSource.FRESH_CLASSIFICATION)
        }

        videoFile.writeText("video-three-updated-and-longer")
        videoFile.setLastModified(System.currentTimeMillis() + 10_000L)

        val secondResolved = cache.resolve(videoFile) {
            classifierCalls += 1
            ResolvedVideoFormat(secondFormat, VideoFormatResolutionSource.FRESH_CLASSIFICATION)
        }

        assertEquals(2, classifierCalls)
        assertEquals(secondFormat, secondResolved.format)
        assertEquals(VideoFormatResolutionSource.FRESH_CLASSIFICATION, secondResolved.source)
    }

    @Test
    fun `malformed cache file falls back to fresh classification`() {
        val workDir = Files.createTempDirectory("video-format-cache-malformed").toFile()
        val cacheFile = workDir.toPath().resolve("video-format-cache.json").toFile().also {
            it.writeText("not valid json")
        }
        val videoFile = workDir.toPath().resolve("sample.mp4").toFile().also {
            it.writeText("video-four")
        }

        val cache = VideoFormatCache(cacheFile)
        var classifierCalls = 0

        val resolved = cache.resolve(videoFile) {
            classifierCalls += 1
            ResolvedVideoFormat(
                VideoFormat(VideoProjection.FLAT, VideoStereoMode.MONO),
                VideoFormatResolutionSource.FRESH_CLASSIFICATION,
            )
        }

        assertEquals(1, classifierCalls)
        assertEquals(VideoFormatResolutionSource.FRESH_CLASSIFICATION, resolved.source)
    }

    @Test
    fun `old cache schema is ignored and reclassified`() {
        val workDir = Files.createTempDirectory("video-format-cache-version").toFile()
        val cacheFile = workDir.toPath().resolve("video-format-cache.json").toFile().also {
            it.writeText(
                """
                {
                  "version": 3,
                  "entries": [
                    {
                      "path": "/sdcard/PoeticsVideos/Everest.mp4",
                      "sizeBytes": 1,
                      "lastModifiedMs": 1,
                      "projection": "FLAT",
                      "stereoMode": "MONO"
                    }
                  ]
                }
                """.trimIndent()
            )
        }
        val videoFile = workDir.toPath().resolve("sample.mp4").toFile().also {
            it.writeText("video-five")
        }

        val cache = VideoFormatCache(cacheFile)
        var classifierCalls = 0

        val resolved = cache.resolve(videoFile) {
            classifierCalls += 1
            ResolvedVideoFormat(
                VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM),
                VideoFormatResolutionSource.FRESH_CLASSIFICATION,
            )
        }

        assertEquals(1, classifierCalls)
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM), resolved.format)
        assertEquals(VideoFormatResolutionSource.FRESH_CLASSIFICATION, resolved.source)
    }
}