package com.poetics.kiosk

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import android.util.Log

/**
 * Opens the system "All files access" screen for Kiosk on every fresh app start until the
 * grant is given. That access is what lets Kiosk read `/sdcard/Managed files/` (HMS file
 * deployment) and the legacy `/sdcard/PoeticsVideos/` (see [VideoStorage]).
 *
 * Asked only from onCreate (never onResume), so returning from the settings screen does not
 * reopen it. Skipped on boot auto-play launches so it never covers a running film. Declining
 * or being unable to open the screen never blocks the app — the app media folder works
 * without it.
 */
object AllFilesAccessPrompt {

    private const val TAG = "AllFilesAccessPrompt"

    /**
     * Pure rule: ask when the grant is missing, on a genuinely fresh start (not a recreate
     * after rotation/process restore) and not during an unattended boot auto-play.
     */
    internal fun shouldAsk(hasAccess: Boolean, isFreshStart: Boolean, isBootAutoPlay: Boolean): Boolean =
        !hasAccess && isFreshStart && !isBootAutoPlay

    fun maybeAsk(activity: Activity, isFreshStart: Boolean, isBootAutoPlay: Boolean) {
        if (!shouldAsk(VideoStorage.hasAllFilesAccess(), isFreshStart, isBootAutoPlay)) return

        val appScreen = Intent(Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION)
            .setData(Uri.parse("package:${activity.packageName}"))
        try {
            activity.startActivity(appScreen)
            Log.i(TAG, "Opened All files access screen")
        } catch (e: ActivityNotFoundException) {
            try {
                activity.startActivity(Intent(Settings.ACTION_MANAGE_ALL_FILES_ACCESS_PERMISSION))
            } catch (e2: Exception) {
                Log.w(TAG, "Could not open All files access screen", e2)
            }
        } catch (e: Exception) {
            Log.w(TAG, "Could not open All files access screen", e)
        }
    }
}
