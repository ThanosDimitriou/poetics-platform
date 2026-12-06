package com.poetics.kiosk

import android.content.Context
import android.os.Build
import android.os.Environment
import android.util.Log
import java.io.File

/**
 * Decides which folder Kiosk reads videos, subtitles and intro.mp4 from.
 *
 * Primary: the app's own shared-media folder, [Constants.VIDEO_DIR]
 * (`/sdcard/Android/media/com.poetics.kiosk/`). The app reads it without any
 * storage permission, so managed (MDM / Horizon managed services) headsets need
 * no per-device grant. `adb push` and MDM file deployment can write to it.
 * Note: Android deletes this folder when the app is uninstalled (updates keep it).
 *
 * Fallbacks, tried in this order, only when the primary folder holds no videos AND the
 * app has "All files access" (requested on each start by [AllFilesAccessPrompt] until granted; or grant over adb):
 *  1. [Constants.MANAGED_VIDEO_DIR] (`/sdcard/Managed files/`) — where Horizon managed
 *     services puts files assigned to a headset or shared-mode preset.
 *  2. [Constants.LEGACY_VIDEO_DIR] (`/sdcard/PoeticsVideos/`) — headsets set up before the
 *     app media folder existed.
 *  3. [Constants.DOWNLOAD_VIDEO_DIR] (`/sdcard/Download/`) — files copied by hand over USB or
 *     the Files app. Last, because it can hold unrelated files.
 * The first folder in that order that holds a video wins (an intro.mp4 counts as a video).
 */
object VideoStorage {

    private const val TAG = "VideoStorage"

    val primaryDir: File get() = File(Constants.VIDEO_DIR)
    val managedDir: File get() = File(Constants.MANAGED_VIDEO_DIR)
    val legacyDir: File get() = File(Constants.LEGACY_VIDEO_DIR)
    val downloadDir: File get() = File(Constants.DOWNLOAD_VIDEO_DIR)

    /** Ask the system to create the primary folder (apps can't mkdir it themselves). */
    fun ensurePrimaryDir(context: Context) {
        try {
            val dirs = context.externalMediaDirs
            Log.i(TAG, "App media dir ready: ${dirs.firstOrNull()?.absolutePath}")
        } catch (e: Exception) {
            Log.w(TAG, "Could not create app media dir", e)
        }
    }

    /** The folder to read videos from right now. */
    fun videoDir(): File = resolve(primaryDir, listOf(managedDir, legacyDir, downloadDir), hasAllFilesAccess())

    /** True if the app holds "All files access" and can therefore read the shared-storage folders. */
    fun hasAllFilesAccess(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()

    /** Pure selection rule — see class docs. */
    internal fun resolve(primary: File, sharedFallbacks: List<File>, sharedReadable: Boolean): File =
        when {
            containsVideos(primary) -> primary
            sharedReadable -> sharedFallbacks.firstOrNull { containsVideos(it) } ?: primary
            else -> primary
        }

    private fun containsVideos(dir: File): Boolean =
        dir.listFiles()?.any { it.isFile && it.extension.lowercase() in Constants.VIDEO_EXTENSIONS } == true
}
