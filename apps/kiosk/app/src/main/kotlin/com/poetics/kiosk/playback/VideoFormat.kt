package com.poetics.kiosk.playback

import android.media.MediaMetadataRetriever
import java.io.File

/**
 * Standalone video format classification for the kiosk.
 *
 * Extracted from the headset app's VideoType/VideoFormat detection logic
 * but without the caching layer or Supabase dependencies.
 *
 * Detection strategy (ordered by priority):
 *   1. Filename convention: "_360" → 360°, "_180" → 180°, "_LR/_SBS" → LR stereo, "_TB/_OU" → TB stereo.
 *   2. Dimension-based: large square (≥3000×3000) → TB stereo; very wide ~4:1 (≥7000) → LR stereo; 2:1 → mono 360.
 *   3. Everything else → FLAT.
 */
enum class VideoProjection { FLAT, EQUIRECT_180, EQUIRECT_360, EAC, FISHEYE }

enum class VideoStereoMode { MONO, LEFT_RIGHT, TOP_BOTTOM }

data class VideoFormat(
    val projection: VideoProjection,
    val stereoMode: VideoStereoMode,
) {
    /** True if this format needs spatial/immersive (non-flat) playback. */
    val usesImmersive: Boolean
        get() = projection != VideoProjection.FLAT || stereoMode != VideoStereoMode.MONO

    companion object {
        val FLAT_2D = VideoFormat(VideoProjection.FLAT, VideoStereoMode.MONO)
        val EQUIRECT_360_2D = VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.MONO)

        /**
         * Detect video format from a file.
         *
         * Strategy:
         *   1. Check filename for projection hint ("_360" → EQUIRECT_360).
         *   2. Read actual dimensions via MediaMetadataRetriever.
         *   3. Large square (≥3000×3000) → TOP_BOTTOM stereo.
         *   4. 2:1 aspect ratio (≥1800×900) → MONO.
         *   5. Default to FLAT if nothing matches.
         */
        fun fromFile(videoFile: File): VideoFormat {
            return resolve(videoFile.name, readDimensions(videoFile))
        }

        internal fun resolve(fileName: String, dimensions: Pair<Int, Int>?): VideoFormat {
            // 1. Check filename for projection + stereo hints
            val nameGuess = fromFileName(fileName)

            if (nameGuess.usesImmersive) {
                // Explicit packing wins; 180 LR and 360 mono can share a 2:1 frame.
                if (nameGuess.stereoMode != VideoStereoMode.MONO) return nameGuess
                // Filename says immersive — refine stereo mode if dimensions are conclusive
                if (dimensions != null && nameGuess.projection == VideoProjection.EQUIRECT_360) {
                    val dimensionStereo = stereoFromDimensions(dimensions.first, dimensions.second)
                    // Use dimension-based stereo if it's more specific than filename guess
                    if (dimensionStereo != VideoStereoMode.MONO) {
                        return VideoFormat(nameGuess.projection, dimensionStereo)
                    }
                }
                return nameGuess
            }

            // 2. No filename hint — use dimension-based detection
            if (dimensions != null) {
                return dimensionBasedDetection(dimensions.first, dimensions.second) ?: FLAT_2D
            }

            return FLAT_2D
        }

        /**
         * Filename-based format detection.
         *
         * Convention:
         *   "_360"              → EQUIRECT_360
         *   "_180"              → EQUIRECT_180
         *   "_LR", "_SBS"        → LEFT_RIGHT stereo (side-by-side)
         *   "_TB", "_OU"         → TOP_BOTTOM stereo (over-under)
         */
        fun fromFileName(fileName: String): VideoFormat {
            val base = fileName.substringBeforeLast('.').lowercase()
            val tokens = base.split('_').toSet()

            val projection = when {
                base == "intro" -> VideoProjection.EQUIRECT_360  // kiosk intro video
                "180" in tokens -> VideoProjection.EQUIRECT_180
                "360" in tokens -> VideoProjection.EQUIRECT_360
                else -> VideoProjection.FLAT
            }

            val stereo = when {
                tokens.any { it in setOf("lr", "sbs", "3dlr") } -> VideoStereoMode.LEFT_RIGHT
                tokens.any { it in setOf("tb", "ou", "3dtb") } -> VideoStereoMode.TOP_BOTTOM
                else -> VideoStereoMode.MONO
            }

            return VideoFormat(projection, stereo)
        }

        /** Determine stereo mode from dimensions. */
        private fun stereoFromDimensions(width: Int, height: Int): VideoStereoMode {
            if (width <= 0 || height <= 0) return VideoStereoMode.MONO
            val aspectRatio = width.toFloat() / height.toFloat()

            // Large square (e.g. 4320×4320) → top-bottom stereo
            if (width >= 3000 && height >= 3000 && aspectRatio in 0.95f..1.05f) {
                return VideoStereoMode.TOP_BOTTOM
            }
            // Very wide (e.g. 8640×2160, ~4:1) → left-right / side-by-side stereo
            if (width >= 7000 && height >= 1800 && aspectRatio in 3.7f..4.5f) {
                return VideoStereoMode.LEFT_RIGHT
            }
            return VideoStereoMode.MONO
        }

        private fun dimensionBasedDetection(width: Int, height: Int): VideoFormat? {
            if (width <= 0 || height <= 0) return null
            val aspectRatio = width.toFloat() / height.toFloat()

            // Large square → 360° top-bottom stereo
            if (width >= 3000 && height >= 3000 && aspectRatio in 0.95f..1.05f) {
                return VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.TOP_BOTTOM)
            }
            // Very wide → 360° left-right stereo
            if (width >= 7000 && height >= 1800 && aspectRatio in 3.7f..4.5f) {
                return VideoFormat(VideoProjection.EQUIRECT_360, VideoStereoMode.LEFT_RIGHT)
            }
            // 2:1 aspect ratio → 360° mono
            if (width >= 1800 && height >= 900 && aspectRatio in 1.85f..2.15f) {
                return EQUIRECT_360_2D
            }
            return null
        }

        private fun readDimensions(videoFile: File): Pair<Int, Int>? {
            val retriever = MediaMetadataRetriever()
            return try {
                retriever.setDataSource(videoFile.absolutePath)
                val width = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)
                    ?.toIntOrNull() ?: return null
                val height = retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)
                    ?.toIntOrNull() ?: return null
                Pair(width, height)
            } catch (_: Exception) {
                null
            } finally {
                retriever.release()
            }
        }
    }
}
