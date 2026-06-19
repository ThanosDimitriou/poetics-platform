package com.poetics.player.realtime

import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.util.Log

/**
 * Battery info data class shared between RealtimeManager and HeartbeatService.
 */
data class BatteryInfo(
    val percent: Int?,
    val isCharging: Boolean?,
    val temperatureCelsius: Float?,
)

/**
 * Abstraction for reading battery info — injectable for testing.
 * Production code uses [AndroidBatteryInfoProvider]; tests use a fake.
 */
interface BatteryInfoProvider {
    fun getBatteryInfo(): BatteryInfo
}

/**
 * Default implementation using Android's BatteryManager + sticky broadcast.
 */
class AndroidBatteryInfoProvider(private val context: Context) : BatteryInfoProvider {

    override fun getBatteryInfo(): BatteryInfo {
        return try {
            val batteryManager = context.getSystemService(Context.BATTERY_SERVICE) as? BatteryManager
            val percent = batteryManager?.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
            val isCharging = batteryManager?.isCharging

            // Temperature from sticky broadcast (BatteryManager doesn't expose it directly)
            val batteryIntent = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
            val tempRaw = batteryIntent?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -1) ?: -1
            val tempCelsius = if (tempRaw > 0) tempRaw / 10f else null

            BatteryInfo(
                percent = if (percent != null && percent in 0..100) percent else null,
                isCharging = isCharging,
                temperatureCelsius = tempCelsius,
            )
        } catch (e: Exception) {
            Log.w(TAG, "Failed to read battery info: ${e.message}")
            BatteryInfo(percent = null, isCharging = null, temperatureCelsius = null)
        }
    }

    companion object {
        private const val TAG = "BatteryInfoProvider"
    }
}
