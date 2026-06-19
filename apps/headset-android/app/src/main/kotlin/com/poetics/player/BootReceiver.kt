package com.poetics.player

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/**
 * Starts the app on boot so the heartbeat resumes after a reboot.
 * On Quest, this ensures the player is ready as soon as the headset wakes.
 */
class BootReceiver : BroadcastReceiver() {

    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action == Intent.ACTION_BOOT_COMPLETED ||
            intent.action == "android.intent.action.QUICKBOOT_POWERON"
        ) {
            val launchIntent = Intent(context, com.poetics.player.ui.UnifiedActivity::class.java).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            context.startActivity(launchIntent)
        }
    }
}
