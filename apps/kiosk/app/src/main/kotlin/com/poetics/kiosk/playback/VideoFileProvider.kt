package com.poetics.kiosk.playback

import android.net.Uri
import com.poetics.kiosk.Constants
import com.poetics.kiosk.VideoStorage
import java.io.File

/**
 * Discovers video files in the active video folder (see VideoStorage).
 *
 * Pure file-system logic extracted from the headset app's SubtitleResolver.
 * No runtime coupling — standalone implementation.
 */
object VideoFileProvider {

    /**
     * List all supported video files in the active video folder, sorted alphabetically.
     */
    fun listVideos(videoDir: File = VideoStorage.videoDir()): List<String> {
        if (!videoDir.exists() || !videoDir.isDirectory) return emptyList()
        return videoDir.listFiles()
            ?.filter { it.isFile && it.extension.lowercase() in Constants.VIDEO_EXTENSIONS }
            ?.filter { it.name != Constants.INTRO_VIDEO_NAME }
            ?.map { it.name }
            ?.sorted()
            ?: emptyList()
    }

    /**
     * Check whether a specific video file exists in the active video folder.
     */
    fun videoExists(videoFileName: String, videoDir: File = VideoStorage.videoDir()): Boolean {
        return File(videoDir, videoFileName).exists()
    }

    /**
     * Get the file:// URI for a video in the active video folder.
     */
    fun videoUri(videoFileName: String, videoDir: File = VideoStorage.videoDir()): Uri {
        return Uri.fromFile(File(videoDir, videoFileName))
    }
}
