package com.poetics.player.kiosk

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.util.Log

/**
 * Manages kiosk / lock-task mode during video playback.
 *
 * When the APK is device-owner (via MDM or `dpm set-device-owner`):
 *   - Whitelists this package for lock-task mode
 *   - Starts lock-task on playback begin → prevents system overlay / exit
 *   - Stops lock-task on playback end → restores normal navigation
 *
 * If NOT device-owner, do not call startLockTask(): Android screen pinning can
 * show a system confirmation dialog, which breaks unattended kiosk wake/playback.
 */
class KioskManager(private val context: Context) {

    private val dpm: DevicePolicyManager? =
        context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager

    private val adminComponent = PoeticsDeviceAdminReceiver.getComponentName(context)

    /** Whether this APK is the device owner (full kiosk capabilities). */
    val isDeviceOwner: Boolean
        get() = dpm?.isDeviceOwnerApp(context.packageName) == true

    /** Whether this APK has active device admin. */
    val isAdminActive: Boolean
        get() = dpm?.isAdminActive(adminComponent) == true

    /**
     * Enter lock-task mode (call when playback starts).
     * If device-owner, this fully locks the device to this app.
     */
    fun enterLockTask(activity: Activity) {
        try {
            if (!isDeviceOwner) {
                Log.w(TAG, "Skipping lock task: app is not device-owner, avoiding screen-pinning prompt")
                return
            }

            dpm?.setLockTaskPackages(adminComponent, arrayOf(context.packageName))
            Log.i(TAG, "Package whitelisted for lock-task (device-owner)")
            activity.startLockTask()
            Log.i(TAG, "Lock task started")
        } catch (e: SecurityException) {
            Log.w(TAG, "Cannot start lock task: ${e.message}")
        } catch (e: Exception) {
            Log.e(TAG, "Error starting lock task", e)
        }
    }

    /**
     * Exit lock-task mode (call when playback stops / returns to idle).
     */
    fun exitLockTask(activity: Activity) {
        try {
            activity.stopLockTask()
            Log.i(TAG, "Lock task stopped")
        } catch (e: Exception) {
            Log.w(TAG, "Error stopping lock task: ${e.message}")
        }
    }

    companion object {
        private const val TAG = "KioskManager"
    }
}
