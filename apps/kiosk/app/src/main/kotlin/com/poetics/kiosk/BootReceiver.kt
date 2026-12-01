package com.poetics.kiosk

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.util.Log
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking

/**
 * Receives BOOT_COMPLETED and, if kiosk is armed, launches MainActivity.
 *
 * Wake behavior:
 *   - Reads arm state from DataStore (synchronous snapshot via runBlocking).
 *   - If armed with a valid video, wakes the screen and starts the activity.
 *   - If not armed, does nothing.
 *
 * This receiver is registered in AndroidManifest.xml with BOOT_COMPLETED intent filter.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return

        Log.i(TAG, "Boot completed — checking kiosk arm state")

        // Read current state synchronously so the receiver can finish promptly.
        val store = com.poetics.kiosk.data.KioskStateStore(context)
        val isArmed = runBlocking { store.isArmed.first() }

        if (!isArmed) {
            Log.i(TAG, "Kiosk not armed — no auto-launch")
            return
        }

        val video = runBlocking { store.selectedVideo.first() }

        if (video.isNullOrBlank()) {
            Log.w(TAG, "Kiosk armed but no video selected — no auto-launch")
            return
        }

        Log.i(TAG, "Kiosk armed with video=$video — launching MainActivity")

        // Wake the device screen
        val powerManager = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
        if (powerManager != null && !powerManager.isInteractive) {
            @Suppress("DEPRECATION")
            val wakeLock = powerManager.newWakeLock(
                PowerManager.SCREEN_BRIGHT_WAKE_LOCK or PowerManager.ACQUIRE_CAUSES_WAKEUP,
                "${context.packageName}:boot-wake",
            )
            wakeLock.acquire(10_000L)
            wakeLock.release()
            Log.i(TAG, "Wake lock acquired and released for boot launch")
        }

        // Launch MainActivity
        val launchIntent = Intent(context, MainActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            putExtra(EXTRA_AUTO_PLAY, true)
        }
        context.startActivity(launchIntent)
    }

    companion object {
        private const val TAG = "BootReceiver"
        const val EXTRA_AUTO_PLAY = "auto_play"
    }
}
