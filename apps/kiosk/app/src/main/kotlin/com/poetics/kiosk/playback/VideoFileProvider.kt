package com.poetics.kiosk.playback

import android.net.Uri
import com.poetics.kiosk.Constants
import java.io.File

/**
 * Discovers video files in the PoeticsVideos directory.
 *
 * Pure file-system logic extracted from the headset app's SubtitleResolver.
 * No runtime coupling — standalone implementation.
 */
object VideoFileProvider {

    /**
     * List all supported video files in VIDEO_DIR, sorted alphabetically.
     */
    fun listVideos(videoDir: File = File(Constants.VIDEO_DIR)): List<String> {
        if (!videoDir.exists() || !videoDir.isDirectory) return emptyList()
        return videoDir.listFiles()
            ?.filter { it.isFile && it.extension.lowercase() in Constants.VIDEO_EXTENSIONS }
            ?.filter { it.name != Constants.INTRO_VIDEO_NAME }
            ?.map { it.name }
            ?.sorted()
            ?: emptyList()
    }

    /**
     * Check whether a specific video file exists in VIDEO_DIR.
     */
    fun videoExists(videoFileName: String, videoDir: File = File(Constants.VIDEO_DIR)): Boolean {
        return File(videoDir, videoFileName).exists()
    }

    /**
     * Get the file:// URI for a video in VIDEO_DIR.
     */
    fun videoUri(videoFileName: String, videoDir: File = File(Constants.VIDEO_DIR)): Uri {
        return Uri.fromFile(File(videoDir, videoFileName))
    }
}
