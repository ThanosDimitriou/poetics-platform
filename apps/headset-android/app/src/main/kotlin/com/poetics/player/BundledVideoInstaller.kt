package com.poetics.player

import android.content.Context
import android.util.Log
import java.io.File

class BundledVideoInstaller {

    fun install(context: Context) {
        val videoDir = File(Constants.VIDEO_DIR)
        if (!videoDir.exists() && !videoDir.mkdirs()) {
            Log.w(TAG, "Failed to create bundled video directory: ${videoDir.absolutePath}")
            return
        }

        BUNDLED_VIDEOS.forEach { bundledVideo ->
            installBundledVideo(context, videoDir, bundledVideo)
        }
    }

    private fun installBundledVideo(
        context: Context,
        videoDir: File,
        bundledVideo: BundledVideo,
    ) {
        // Quick check: if all target files exist, skip the asset read entirely.
        val allExist = bundledVideo.targetFileNames.all { File(videoDir, it).exists() }
        if (allExist) return

        // Write the asset to a single staging file (single read), then copy to
        // each target that is missing or has a size mismatch.  This avoids the
        // old approach of streaming the asset once for size and once more per
        // missing target — cutting IO in half on large 360° videos.
        val stagingFile = File(videoDir, "${bundledVideo.assetPath.substringAfterLast('/')}.staging")
        try {
            context.assets.open(bundledVideo.assetPath).use { input ->
                stagingFile.outputStream().buffered().use { output ->
                    input.copyTo(output)
                }
            }
            val assetSize = stagingFile.length()

            bundledVideo.targetFileNames.forEach { targetFileName ->
                val targetFile = File(videoDir, targetFileName)
                if (targetFile.exists() && targetFile.length() == assetSize) {
                    return@forEach
                }

                if (targetFile.exists() && !targetFile.delete()) {
                    error("Failed to replace bundled video at ${targetFile.absolutePath}")
                }

                stagingFile.copyTo(targetFile, overwrite = true)
                Log.i(TAG, "Installed bundled video ${bundledVideo.assetPath} -> ${targetFile.absolutePath}")
            }
        } finally {
            stagingFile.delete()
        }
    }

    private data class BundledVideo(
        val assetPath: String,
        val targetFileNames: List<String>,
    )

    companion object {
        private const val TAG = "BundledVideoInstaller"

        private val BUNDLED_VIDEOS = listOf(
            BundledVideo(
                assetPath = "bundled-videos/poetics_logo_intro_360.mp4",
                targetFileNames = listOf(
                    "intro_360.mp4",
                    "poetics_logo_intro_360.mp4",
                ),
            ),
        )
    }
}