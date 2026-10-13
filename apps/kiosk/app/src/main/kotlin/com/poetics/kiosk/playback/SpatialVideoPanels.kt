package com.poetics.kiosk.playback

import com.meta.spatial.runtime.StereoMode
import com.meta.spatial.toolkit.Equirect180ShapeOptions
import com.meta.spatial.toolkit.Equirect360ShapeOptions
import com.meta.spatial.toolkit.MediaPanelRenderOptions
import com.meta.spatial.toolkit.MediaPanelSettings
import com.meta.spatial.toolkit.MediaPanelShapeOptions
import com.meta.spatial.toolkit.PixelDisplayOptions
import com.meta.spatial.toolkit.QuadShapeOptions

/** SDK registrations are immutable: distinguish the complete format, not just mono/stereo. */
internal class SpatialVideoPanels(main: VideoFormat, intro: VideoFormat?) {
    val mainPanelId = 1001
    val introPanelId = if (intro == null || intro == main) mainPanelId else 1002
    val formats: Map<Int, VideoFormat> = buildMap {
        put(mainPanelId, main)
        if (intro != null) put(introPanelId, intro)
    }

    companion object {
        // Mapping stays JVM-testable; MediaPanelRenderOptions' default sampler
        // reads Android Build.BOARD, so assemble those runtime options separately.
        fun mapping(format: VideoFormat): SpatialPanelMapping {
            val shape = when (format.projection) {
                VideoProjection.FLAT -> QuadShapeOptions(width = 6.4f, height = 3.6f)
                VideoProjection.EQUIRECT_180 -> Equirect180ShapeOptions(radius = 300f)
                VideoProjection.EQUIRECT_360 -> Equirect360ShapeOptions(radius = 300f)
                VideoProjection.EAC, VideoProjection.FISHEYE ->
                    throw IllegalArgumentException("Unsupported kiosk projection: ${format.projection}")
            }
            val dimensions = when (format.projection) {
                VideoProjection.FLAT -> when (format.stereoMode) {
                    VideoStereoMode.MONO -> 1920 to 1080
                    VideoStereoMode.LEFT_RIGHT -> 3840 to 1080
                    VideoStereoMode.TOP_BOTTOM -> 1920 to 2160
                }
                VideoProjection.EQUIRECT_180 -> when (format.stereoMode) {
                    VideoStereoMode.MONO -> 2160 to 2160
                    VideoStereoMode.LEFT_RIGHT -> 4320 to 2160
                    VideoStereoMode.TOP_BOTTOM -> 2160 to 4320
                }
                else -> when (format.stereoMode) {
                    VideoStereoMode.MONO -> 4320 to 2160
                    VideoStereoMode.LEFT_RIGHT -> 4320 to 1080
                    VideoStereoMode.TOP_BOTTOM -> 4320 to 4320
                }
            }
            return SpatialPanelMapping(
                shape = shape,
                display = PixelDisplayOptions(dimensions.first, dimensions.second),
                stereoMode = when (format.stereoMode) {
                    VideoStereoMode.MONO -> StereoMode.None
                    VideoStereoMode.LEFT_RIGHT -> StereoMode.LeftRight
                    VideoStereoMode.TOP_BOTTOM -> StereoMode.UpDown
                },
            )
        }

        fun settings(format: VideoFormat): MediaPanelSettings {
            val mapping = mapping(format)
            return MediaPanelSettings(
                shape = mapping.shape,
                display = mapping.display,
                rendering = MediaPanelRenderOptions(stereoMode = mapping.stereoMode, zIndex = -1),
            )
        }
    }
}

internal data class SpatialPanelMapping(
    val shape: MediaPanelShapeOptions,
    val display: PixelDisplayOptions,
    val stereoMode: StereoMode,
)
