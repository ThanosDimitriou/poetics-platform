package com.poetics.player.integration

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

class HeartbeatTelemetryTest : BaseIntegrationTest() {
    @Test
    fun `device telemetry persists without control-topic broadcast permission`() = runTest {
        assumeTrue(isConfigured, "Local integration backend not configured")
        withContext(Dispatchers.IO) {
            val deviceId = device.pairResponse!!.deviceId
            assertTrue(device.sendTelemetry("playing", 42, 600, batteryPercent = 88,
                isCharging = false, temp = 32.5f).ok)
            val telemetry = dashboard.awaitDurableTelemetry(deviceId, 42)
            assertEquals("playing", telemetry.playbackState)
            assertEquals(600, telemetry.playbackDurationSeconds)
            assertEquals(88, telemetry.batteryPercent)
            assertFalse(telemetry.isCharging!!)
            assertEquals(32.5f, telemetry.temperatureCelsius)
            for (position in listOf(100, 101, 102)) {
                assertTrue(device.sendTelemetry("playing", position, 600, batteryPercent = 87).ok)
                assertEquals(position, dashboard.awaitDurableTelemetry(deviceId, position).playbackPositionSeconds)
            }
        }
    }
}
