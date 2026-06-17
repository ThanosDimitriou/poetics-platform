package com.poetics.player.kiosk

import android.app.admin.DeviceAdminReceiver
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.util.Log

/**
 * Device admin receiver for lock-task / device-owner mode.
 *
 * This enables the APK to use startLockTask() for kiosk lockdown during
 * playback. Full device-owner capabilities (suppressing system buttons,
 * rebooting) require setting this as device owner via ADB:
 *
 *   adb shell dpm set-device-owner com.poetics.player/.kiosk.PoeticsDeviceAdminReceiver
 *
 * Or through an MDM solution (ArborXR / ManageXR).
 */
class PoeticsDeviceAdminReceiver : DeviceAdminReceiver() {

    override fun onEnabled(context: Context, intent: Intent) {
        super.onEnabled(context, intent)
        Log.i(TAG, "Device admin enabled")
    }

    override fun onDisabled(context: Context, intent: Intent) {
        super.onDisabled(context, intent)
        Log.i(TAG, "Device admin disabled")
    }

    override fun onLockTaskModeEntering(context: Context, intent: Intent, pkg: String) {
        super.onLockTaskModeEntering(context, intent, pkg)
        Log.i(TAG, "Entering lock task mode: $pkg")
    }

    override fun onLockTaskModeExiting(context: Context, intent: Intent) {
        super.onLockTaskModeExiting(context, intent)
        Log.i(TAG, "Exiting lock task mode")
    }

    companion object {
        private const val TAG = "DeviceAdmin"

        fun getComponentName(context: Context): ComponentName {
            return ComponentName(context, PoeticsDeviceAdminReceiver::class.java)
        }
    }
}
