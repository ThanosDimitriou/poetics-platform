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
 * Fallback: the old [Constants.LEGACY_VIDEO_DIR] (`/sdcard/PoeticsVideos/`),
 * used only when the primary folder holds no videos AND the app already has
 * "All files access" — i.e. headsets that were set up before this change.
 */
object VideoStorage {

    private const val TAG = "VideoStorage"

    val primaryDir: File get() = File(Constants.VIDEO_DIR)
    val legacyDir: File get() = File(Constants.LEGACY_VIDEO_DIR)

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
    fun videoDir(): File = resolve(primaryDir, legacyDir, hasLegacyAccess())

    /** True if the app holds "All files access" and can therefore read the legacy folder. */
    fun hasLegacyAccess(): Boolean =
        Build.VERSION.SDK_INT >= Build.VERSION_CODES.R && Environment.isExternalStorageManager()

    /** Pure selection rule — see class docs. */
    internal fun resolve(primary: File, legacy: File, legacyReadable: Boolean): File = when {
        containsVideos(primary) -> primary
        legacyReadable && containsVideos(legacy) -> legacy
        else -> primary
    }

    private fun containsVideos(dir: File): Boolean =
        dir.listFiles()?.any { it.isFile && it.extension.lowercase() in Constants.VIDEO_EXTENSIONS } == true
}
