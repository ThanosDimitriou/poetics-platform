package com.poetics.kiosk.playback

import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.Equirect180ShapeOptions
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.QuadShapeOptions
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class SpatialVideoPanelsTest {
    @Test
    fun `all supported projection and packing combinations map to actual SDK settings`() {
        val shapes = mapOf(
            VideoProjection.FLAT to QuadShapeOptions::class.java,
            VideoProjection.EQUIRECT_180 to Equirect180ShapeOptions::class.java,
            VideoProjection.EQUIRECT_360 to Equirect360ShapeOptions::class.java,
        )
        val stereoModes = mapOf(
            VideoStereoMode.MONO to StereoMode.None,
            VideoStereoMode.LEFT_RIGHT to StereoMode.LeftRight,
            VideoStereoMode.TOP_BOTTOM to StereoMode.UpDown,
        )
        for ((projection, shape) in shapes) {
            for ((packing, sdkMode) in stereoModes) {
                val settings = SpatialVideoPanels.mapping(VideoFormat(projection, packing))
                assertTrue(shape.isInstance(settings.shape), "$projection/$packing shape")
                assertEquals(sdkMode, settings.stereoMode)
                val display = settings.display
                val eyeWidth = display.width / if (packing == VideoStereoMode.LEFT_RIGHT) 2 else 1
                val eyeHeight = display.height / if (packing == VideoStereoMode.TOP_BOTTOM) 2 else 1
                val expectedRatio = when (projection) {
                    VideoProjection.FLAT -> 16.0 / 9.0
                    VideoProjection.EQUIRECT_180 -> 1.0
                    else -> 2.0
                }
                assertEquals(expectedRatio, eyeWidth.toDouble() / eyeHeight, 0.001)
            }
        }
    }

    @Test
    fun `same stereo packing with different projection gets separate panels`() {
        val main = VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.MONO)
        val intro = VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.MONO)
        val plan = SpatialVideoPanels(main, intro)
        assertNotEquals(plan.mainPanelId, plan.introPanelId)
        assertEquals(main, plan.formats[plan.mainPanelId])
        assertEquals(intro, plan.formats[plan.introPanelId])
    }

    @Test
    fun `left right and top bottom video cannot share a stereo registration`() {
        val main = VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.LEFT_RIGHT)
        val intro = VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM)
        val plan = SpatialVideoPanels(main, intro)
        assertEquals(2, plan.formats.size)
        assertEquals(StereoMode.LeftRight, SpatialVideoPanels.mapping(plan.formats.getValue(plan.mainPanelId)).stereoMode)
        assertEquals(StereoMode.UpDown, SpatialVideoPanels.mapping(plan.formats.getValue(plan.introPanelId)).stereoMode)
    }

    @Test
    fun `identical formats reuse one panel and no intro needs no extra surface`() {
        val format = VideoFormat.EQUIRECT_360_2D
        for (intro in listOf(null, format)) {
            val plan = SpatialVideoPanels(format, intro)
            assertEquals(1, plan.formats.size)
            assertEquals(plan.mainPanelId, plan.introPanelId)
        }
    }

    @Test
    fun `reserved unsupported projections are rejected instead of approximated`() {
        for (projection in listOf(VideoProjection.EAC, VideoProjection.FISHEYE)) {
            assertThrows(IllegalArgumentException::class.java) {
                SpatialVideoPanels.mapping(VideoFormat(projection, VideoStereoMode.MONO))
            }
        }
    }

    @Test
    fun `filename hints retain flat stereo and avoid substring false positives`() {
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.LEFT_RIGHT), VideoFormat.fromFileName("label_180_LR.mp4"))
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM), VideoFormat.fromFileName("label_360_OU.mp4"))
        val flatStereo = VideoFormat.fromFileName("label_SBS.mp4")
        assertEquals(VideoFormat(VideoProjection.FLAT, VideoStereoMode.LEFT_RIGHT), flatStereo)
        assertTrue(flatStereo.usesImmersive)
        assertEquals(VideoFormat.FLAT_2D, VideoFormat.fromFileName("walk_outdoors.mp4"))
    }

    @Test
    fun `dimension heuristics do not reinterpret square 180 mono or explicit LR`() {
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.MONO), VideoFormat.resolve("film_180.mp4", 4096 to 4096))
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.LEFT_RIGHT), VideoFormat.resolve("film_180_LR.mp4", 4096 to 4096))
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.LEFT_RIGHT), VideoFormat.resolve("film_360_LR.mp4", 4096 to 4096))
        assertEquals(VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM), VideoFormat.resolve("film_360.mp4", 4096 to 4096))
    }
}
