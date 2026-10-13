package com.poetics.kiosk

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.PowerManager
import android.util.Log
import com.poetics.kiosk.domain.KioskState
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout

/**
 * Receives BOOT_COMPLETED and, if kiosk is armed, launches MainActivity.
 *
 * Wake behavior:
 *   - Reads one atomic DataStore snapshot within the pending broadcast lifetime.
 *   - If armed with a valid video, wakes the screen and starts the activity.
 *   - If not armed, does nothing.
 *
 * This receiver is registered in AndroidManifest.xml with BOOT_COMPLETED intent filter.
 */
open class BootReceiver : BroadcastReceiver() {

    protected open fun acceptsAction(action: String?): Boolean = action == Intent.ACTION_BOOT_COMPLETED

    override fun onReceive(context: Context, intent: Intent) {
        if (!acceptsAction(intent.action)) return

        Log.i(TAG, "Boot completed — checking kiosk arm state")

        val pending = goAsync()
        // This job owns the pending broadcast and always finishes it; no blocking
        // disk read on Android's main thread and no independent long-lived scope.
        CoroutineScope(Dispatchers.Main.immediate).launch {
            try {
                withTimeout(8_000L) {
                    val state = com.poetics.kiosk.data.KioskStateStore(context).state.first()
                    launchIfArmed(context, state)
                }
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                Log.e(TAG, "Unable to auto-launch kiosk after boot", error)
            } finally {
                pending.finish()
            }
        }
    }

    internal fun launchIfArmed(context: Context, state: KioskState) {
        if (!state.isArmed) {
            Log.i(TAG, "Kiosk not armed — no auto-launch")
            return
        }

        val video = state.selectedVideo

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
