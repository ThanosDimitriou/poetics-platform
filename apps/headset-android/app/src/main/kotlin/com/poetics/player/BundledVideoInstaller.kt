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
        // Determine the expected size by streaming through the asset once.
        // This avoids loading the entire video into memory (which can OOM
        // on large 360° files during Application.onCreate).
        val assetSize = context.assets.open(bundledVideo.assetPath).use { input ->
            var total = 0L
            val buf = ByteArray(8192)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                total += n
            }
            total
        }

        bundledVideo.targetFileNames.forEach { targetFileName ->
            val targetFile = File(videoDir, targetFileName)
            if (targetFile.exists() && targetFile.length() == assetSize) {
                return@forEach
            }

            val tempFile = File(videoDir, "$targetFileName.tmp")
            context.assets.open(bundledVideo.assetPath).use { input ->
                tempFile.outputStream().buffered().use { output ->
                    input.copyTo(output)
                }
            }

            if (targetFile.exists() && !targetFile.delete()) {
                tempFile.delete()
                error("Failed to replace bundled video at ${targetFile.absolutePath}")
            }

            if (!tempFile.renameTo(targetFile)) {
                tempFile.copyTo(targetFile, overwrite = true)
                tempFile.delete()
            }

            Log.i(TAG, "Installed bundled video ${bundledVideo.assetPath} -> ${targetFile.absolutePath}")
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