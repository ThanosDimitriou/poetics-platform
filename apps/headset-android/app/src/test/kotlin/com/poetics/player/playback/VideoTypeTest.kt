package com.poetics.player.playback

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import java.io.File

class VideoTypeTest {

    @Test
    fun `folder labels map to expected video formats`() {
        val cases = mapOf(
            "180 2D/clip.mp4" to VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.MONO),
            "180 3D/clip.mp4" to VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.TOP_BOTTOM),
            "180 3D LR/clip.mp4" to VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.LEFT_RIGHT),
            "2D/clip.mp4" to VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.MONO),
            "3D/clip.mp4" to VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM),
            "3D LR/clip.mp4" to VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.LEFT_RIGHT),
            "EAC 2D/clip.mp4" to VideoFormat(VideoProjection.EAC, VideoStereoMode.MONO),
            "EAC 3D/clip.mp4" to VideoFormat(VideoProjection.EAC, VideoStereoMode.TOP_BOTTOM),
            "Fisheye 2D/clip.mp4" to VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.MONO),
            "Fisheye 3D LR/clip.mp4" to VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.LEFT_RIGHT),
            "Fisheye 3D TB/clip.mp4" to VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.TOP_BOTTOM),
            "Flat 2D/clip.mp4" to VideoFormat(VideoProjection.FLAT, VideoStereoMode.MONO),
            "Flat 3D/clip.mp4" to VideoFormat(VideoProjection.FLAT, VideoStereoMode.TOP_BOTTOM),
            "Flat 3D LR/clip.mp4" to VideoFormat(VideoProjection.FLAT, VideoStereoMode.LEFT_RIGHT),
        )

        cases.forEach { (path, expected) ->
            assertEquals(expected, VideoFormat.fromPath(path), path)
        }
    }

    @Test
    fun `only flat mono stays in standard player`() {
        assertEquals(VideoType.FLAT, VideoFormat.fromPath("Flat 2D/clip.mp4").videoType)
        assertEquals(VideoType.SPATIAL, VideoFormat.fromPath("Flat 3D/clip.mp4").videoType)
        assertEquals(VideoType.SPHERICAL_360, VideoFormat.fromPath("2D/clip.mp4").videoType)
    }

    @Test
    fun `path labels still resolve without file probing`() {
        val resolved = VideoFormat.resolveVideoFile(File("Flat 3D/clip.mp4"))

        assertEquals(VideoFormat(VideoProjection.FLAT, VideoStereoMode.TOP_BOTTOM), resolved.format)
        assertEquals(VideoFormatResolutionSource.EXPLICIT_METADATA, resolved.source)
    }
}