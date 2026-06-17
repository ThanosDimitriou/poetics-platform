package com.poetics.player.playback

import android.media.MediaMetadataRetriever
import android.media.MediaExtractor
import android.media.MediaFormat
import java.io.File

/**
 * Distinguishes between videos that can play in the standard 2D player and
 * videos that need the spatial playback activity.
 *
 * Detection strategy (ordered by priority):
 *   1. Folder/file format labels such as "180 3D LR", "Fisheye 3D TB", or
 *      "Flat 3D".
 *   2. Legacy filename convention: files containing "_360" are treated as
 *      spherical.
 *   3. Embedded stream metadata / dimensions for ambiguous files.
 *
 * The dimension fallback covers square high-resolution captures such as the
 * Everest asset, which does not advertise its mode in the filename. A large
 * square immersive file is treated as top-bottom stereo because each eye is
 * usually a 2:1 equirectangular frame stacked vertically.
 */
enum class VideoType {
    /** Standard flat / rectangular video. */
    FLAT,

    /** 360° equirectangular video projected onto a sphere. */
    SPHERICAL_360,

    /** Spatial playback that is not the legacy mono 360 path. */
    SPATIAL;

    val usesImmersiveActivity: Boolean
        get() = this != FLAT

    companion object {
        /**
         * Detect video type from the filename.
         *
         * Convention: any file whose name (without extension) contains "_360"
         * is treated as spherical equirectangular.
         *
         * Examples:
         *   "underwater_360.mp4"     → SPHERICAL_360
         *   "reef_360_hq.mp4"       → SPHERICAL_360
         *   "echoes_of_the_deep.mp4" → FLAT
         */
        fun fromFileName(fileName: String): VideoType {
            return VideoFormat.fromPath(fileName).videoType
        }

        /**
         * Detect video type from the actual file attributes.
         */
        fun fromVideoFile(videoFile: File): VideoType {
            return VideoFormat.fromVideoFile(videoFile).videoType
        }

        internal fun isLikelyImmersiveDimensions(width: Int, height: Int): Boolean {
            if (width <= 0 || height <= 0) return false

            val aspectRatio = width.toFloat() / height.toFloat()
            val isLargeSquare = width >= 3000 && height >= 3000 && aspectRatio in 0.95f..1.05f
            val isEquirectangular = width >= 1800 && height >= 900 && aspectRatio in 1.85f..2.15f

            return isLargeSquare || isEquirectangular
        }
    }
}

enum class VideoProjection {
    FLAT,
    EQUIRECT_180,
    EQUIRECT_360,
    EAC,
    FISHEYE,
}

enum class VideoStereoMode {
    MONO,
    LEFT_RIGHT,
    TOP_BOTTOM,
}

data class VideoFormat(
    val projection: VideoProjection,
    val stereoMode: VideoStereoMode,
) {
    val videoType: VideoType
        get() = when {
            projection == VideoProjection.FLAT && stereoMode == VideoStereoMode.MONO -> VideoType.FLAT
            projection == VideoProjection.EQUIRECT_360 && stereoMode == VideoStereoMode.MONO -> VideoType.SPHERICAL_360
            else -> VideoType.SPATIAL
        }

    val usesImmersiveActivity: Boolean
        get() = videoType.usesImmersiveActivity

    companion object {
        const val EXTRA_PROJECTION = "video_projection"
        const val EXTRA_STEREO_MODE = "video_stereo_mode"

        val FLAT_2D = VideoFormat(VideoProjection.FLAT, VideoStereoMode.MONO)
        val EQUIRECT_360_2D = VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.MONO)

        private val KNOWN_LABELS = mapOf(
            "180 2d" to VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.MONO),
            "180 3d" to VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.TOP_BOTTOM),
            "180 3d lr" to VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.LEFT_RIGHT),
            "180 3d tb" to VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.TOP_BOTTOM),
            "2d" to EQUIRECT_360_2D,
            "3d" to VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM),
            "3d lr" to VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.LEFT_RIGHT),
            "3d tb" to VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM),
            "eac 2d" to VideoFormat(VideoProjection.EAC, VideoStereoMode.MONO),
            "eac 3d" to VideoFormat(VideoProjection.EAC, VideoStereoMode.TOP_BOTTOM),
            "eac 3d lr" to VideoFormat(VideoProjection.EAC, VideoStereoMode.LEFT_RIGHT),
            "eac 3d tb" to VideoFormat(VideoProjection.EAC, VideoStereoMode.TOP_BOTTOM),
            "fisheye 2d" to VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.MONO),
            "fisheye 3d" to VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.TOP_BOTTOM),
            "fisheye 3d lr" to VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.LEFT_RIGHT),
            "fisheye 3d tb" to VideoFormat(VideoProjection.FISHEYE, VideoStereoMode.TOP_BOTTOM),
            "flat 2d" to FLAT_2D,
            "flat 3d" to VideoFormat(VideoProjection.FLAT, VideoStereoMode.TOP_BOTTOM),
            "flat 3d lr" to VideoFormat(VideoProjection.FLAT, VideoStereoMode.LEFT_RIGHT),
            "flat 3d tb" to VideoFormat(VideoProjection.FLAT, VideoStereoMode.TOP_BOTTOM),
        )

        fun fromPath(path: String): VideoFormat {
            val normalizedSegments = path
                .split('/', '\\')
                .map { normalizeLabel(it.substringBeforeLast('.')) }
                .filter { it.isNotBlank() }

            normalizedSegments.asReversed().forEach { segment ->
                KNOWN_LABELS[segment]?.let { return it }
            }

            val normalizedPath = normalizeLabel(path.substringBeforeLast('.'))
            if ("_360" in path.substringBeforeLast('.').lowercase()) return EQUIRECT_360_2D

            val tokens = normalizedPath.split(' ').filter { it.isNotBlank() }.toSet()
            val hasStereoToken = tokens.any { it in setOf("2d", "3d", "lr", "tb", "sbs", "top", "bottom", "over", "under") }
            val hasProjectionToken = tokens.any { it in setOf("flat", "180", "360", "eac", "fisheye") }
            if (!hasStereoToken && !hasProjectionToken) return FLAT_2D

            val projection = when {
                "flat" in tokens -> VideoProjection.FLAT
                "180" in tokens -> VideoProjection.EQUIRECT_180
                "eac" in tokens -> VideoProjection.EAC
                "fisheye" in tokens -> VideoProjection.FISHEYE
                "360" in tokens || "2d" in tokens || "3d" in tokens -> VideoProjection.EQUIRECT_360
                else -> VideoProjection.FLAT
            }

            val stereoMode = when {
                "lr" in tokens || "sbs" in tokens -> VideoStereoMode.LEFT_RIGHT
                "tb" in tokens || ("top" in tokens && "bottom" in tokens) || ("over" in tokens && "under" in tokens) -> VideoStereoMode.TOP_BOTTOM
                "3d" in tokens -> VideoStereoMode.TOP_BOTTOM
                else -> VideoStereoMode.MONO
            }

            return VideoFormat(projection, stereoMode)
        }

        fun fromVideoFile(videoFile: File): VideoFormat {
            return resolveVideoFile(videoFile).format
        }

        internal fun resolveVideoFile(videoFile: File): ResolvedVideoFormat {
            val pathGuess = fromPath(videoFile.path)
            if (pathGuess != FLAT_2D && !isGeneric360FileName(videoFile.name)) {
                return ResolvedVideoFormat(pathGuess, VideoFormatResolutionSource.EXPLICIT_METADATA)
            }

            val metadataGuess = readMetadataGuess(videoFile)
            val resolvedFormat = metadataGuess ?: pathGuess
            return ResolvedVideoFormat(resolvedFormat, VideoFormatResolutionSource.FRESH_CLASSIFICATION)
        }

        fun fromNames(projectionName: String?, stereoModeName: String?): VideoFormat {
            val projection = projectionName
                ?.let { runCatching { VideoProjection.valueOf(it) }.getOrNull() }
                ?: VideoProjection.EQUIRECT_360
            val stereoMode = stereoModeName
                ?.let { runCatching { VideoStereoMode.valueOf(it) }.getOrNull() }
                ?: VideoStereoMode.MONO
            return VideoFormat(projection, stereoMode)
        }

        private fun normalizeLabel(label: String): String {
            return label
                .lowercase()
                .replace(Regex("[^a-z0-9]+"), " ")
                .trim()
                .replace(Regex("\\s+"), " ")
        }

        private fun isGeneric360FileName(fileName: String): Boolean {
            return "_360" in fileName.substringBeforeLast('.').lowercase()
        }

        private fun readMetadataGuess(videoFile: File): VideoFormat? {
            readMetadataRetrieverGuess(videoFile)?.let { return it }
            return readTrackFormatGuess(videoFile)
        }

        private fun readMetadataRetrieverGuess(videoFile: File): VideoFormat? {
            val retriever = MediaMetadataRetriever()
            return try {
                retriever.setDataSource(videoFile.absolutePath)
                val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
                    ?.toIntOrNull()
                    ?: return null
                val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
                    ?.toIntOrNull()
                    ?: return null

                fromDimensions(width, height) ?: FLAT_2D
            } catch (_: Exception) {
                null
            } finally {
                retriever.release()
            }
        }

        private fun readTrackFormatGuess(videoFile: File): VideoFormat? {
            val extractor = MediaExtractor()
            return try {
                extractor.setDataSource(videoFile.absolutePath)
                for (trackIndex in 0 until extractor.trackCount) {
                    val format = extractor.getTrackFormat(trackIndex)
                    val mime = format.getString(MediaFormat.KEY_MIME) ?: continue
                    if (!mime.startsWith("video/")) continue

                    val width = if (format.containsKey(MediaFormat.KEY_WIDTH)) {
                        format.getInteger(MediaFormat.KEY_WIDTH)
                    } else {
                        0
                    }
                    val height = if (format.containsKey(MediaFormat.KEY_HEIGHT)) {
                        format.getInteger(MediaFormat.KEY_HEIGHT)
                    } else {
                        0
                    }

                    return fromDimensions(width, height) ?: FLAT_2D
                }
                null
            } catch (_: Exception) {
                null
            } finally {
                extractor.release()
            }
        }

        internal fun fromDimensions(width: Int, height: Int): VideoFormat? {
            if (width <= 0 || height <= 0) return null

            val aspectRatio = width.toFloat() / height.toFloat()
            val isLargeSquare = width >= 3000 && height >= 3000 && aspectRatio in 0.95f..1.05f
            if (isLargeSquare) {
                return VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM)
            }

            val isEquirectangular = width >= 1800 && height >= 900 && aspectRatio in 1.85f..2.15f
            if (isEquirectangular) return EQUIRECT_360_2D

            return null
        }
    }
}
