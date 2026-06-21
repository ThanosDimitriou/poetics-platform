package com.poetics.kiosk.domain

import android.app.Activity
import android.app.admin.DevicePolicyManager
import android.content.Context
import android.util.Log
import com.poetics.kiosk.data.KioskStateStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn

/**
 * Manages kiosk arm/disarm lifecycle and lock-task mode.
 *
 * Core rules:
 *   - Arm: persist target video + subtitle preference → auto-launch ready.
 *   - Disarm: clear persistent state → no auto-launch.
 *   - Lock-task (device-owner only): startLockTask() during playback,
 *     stopLockTask() on stop. If not device-owner, never prompt for
 *     screen-pinning; just run fullscreen.
 *   - Manual quit: hard disarm — clears armed state immediately.
 */
class KioskManager(
    private val context: Context,
    private val stateStore: KioskStateStore,
) {
    private val dpm: DevicePolicyManager? =
        context.getSystemService(Context.DEVICE_POLICY_SERVICE) as? DevicePolicyManager

    private val adminComponent = KioskDeviceAdminUtil.getComponentName(context)

    /** Whether this APK is the device owner (full kiosk capabilities). */
    val isDeviceOwner: Boolean
        get() = dpm?.isDeviceOwnerApp(context.packageName) == true

    /** Whether this APK has active device admin. */
    val isAdminActive: Boolean
        get() = dpm?.isAdminActive(adminComponent) == true

    /** Reactive observable state — combines DataStore flows into one snapshot. */
    val state: StateFlow<KioskState> = combine(
        stateStore.isArmed,
        stateStore.selectedVideo,
        stateStore.subtitlesEnabled,
        stateStore.introEnabled,
    ) { armed, video, subs, intro ->
        KioskState(
            isArmed = armed,
            selectedVideo = video,
            subtitlesEnabled = subs,
            introEnabled = intro,
        )
    }.stateIn(
        scope = scope,
        started = SharingStarted.WhileSubscribed(5_000),
        initialValue = KioskState(),
    )

    /**
     * Arm kiosk mode with the given video and subtitle/intro preferences.
     * Persists to DataStore so it survives reboot.
     */
    suspend fun arm(videoFileName: String, enableSubtitles: Boolean = false, enableIntro: Boolean = false) {
        Log.i(TAG, "Arming kiosk with video=$videoFileName subtitles=$enableSubtitles intro=$enableIntro")
        stateStore.arm(videoFileName, enableSubtitles)
        stateStore.setIntroEnabled(enableIntro)
    }

    /**
     * Disarm kiosk mode.
     * Clears all persistent state — no auto-launch on next boot/wake.
     */
    suspend fun disarm() {
        Log.i(TAG, "Disarming kiosk")
        stateStore.disarm()
    }

    /**
     * Enter lock-task mode (call when playback starts).
     * If device-owner, this fully locks the device to this app.
     * If not device-owner, silently no-op (no screen-pinning prompt).
     */
    fun enterLockTask(activity: Activity) {
        if (!isDeviceOwner) {
            Log.w(TAG, "Skipping lock task: app is not device-owner, avoiding screen-pinning prompt")
            return
        }
        try {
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
     * Exit lock-task mode (call when playback stops).
     */
    fun exitLockTask(activity: Activity) {
        try {
            activity.stopLockTask()
            Log.i(TAG, "Lock task stopped")
        } catch (e: Exception) {
            Log.w(TAG, "Error stopping lock task: ${e.message}")
        }
    }

    /**
     * Set subtitle preference without changing arm/selection state.
     */
    suspend fun setSubtitlesEnabled(enabled: Boolean) {
        stateStore.setSubtitlesEnabled(enabled)
    }

    /**
     * Set intro video preference without changing arm/selection state.
     */
    suspend fun setIntroEnabled(enabled: Boolean) {
        stateStore.setIntroEnabled(enabled)
    }

    /**
     * Clear current video selection (keeps arm state unchanged).
     */
    suspend fun clearSelection() {
        stateStore.clearSelection()
    }

    companion object {
        private const val TAG = "KioskManager"
    }
}

/** Scope for combining flows — stored safely as top-level. */
private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
