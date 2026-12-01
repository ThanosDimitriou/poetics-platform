package com.poetics.player.integration

import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

class TelemetryBroadcastTest : BaseIntegrationTest() {

    @Test
    fun testTelemetryBroadcast() = kotlinx.coroutines.runBlocking {
        assumeTrue(isConfigured, "Integration tests not configured in .env")

        val deviceId = device.pairResponse!!.deviceId
        val orgId = device.pairResponse!!.organizationId

        dashboard.joinChannel(orgId)
        device.joinChannel()

        // 1. Send single telemetry broadcast
        device.broadcastTelemetry(
            playbackState = "playing",
            position = 42,
            duration = 600,
            experienceId = "experience-uuid-999",
            batteryPercent = 88,
            isCharging = false,
            temp = 32.5f
        )

        val telemetry = withTimeout(10000) {
            dashboard.telemetryReceived.filter { it.deviceId == deviceId }.first()
        }

        assertEquals("playing", telemetry.playbackState)
        assertEquals(42, telemetry.playbackPositionSeconds)
        assertEquals(600, telemetry.playbackDurationSeconds)
        assertEquals("experience-uuid-999", telemetry.currentExperienceId)
        assertEquals(88, telemetry.batteryPercent)
        assertFalse(telemetry.isCharging!!)
        assertEquals(32.5f, telemetry.temperatureCelsius)

        // 2. Send rapid telemetry (simulating 1s intervals)
        val positions = listOf(100, 101, 102)
        val receivedPositions = mutableListOf<Int>()

        // Start collecting in background before broadcasting
        val collectJob = launch {
            dashboard.telemetryReceived
                .filter { it.deviceId == deviceId && it.playbackPositionSeconds in positions }
                .take(3)
                .map { it.playbackPositionSeconds!! }
                .collect { receivedPositions.add(it) }
        }

        for (pos in positions) {
            device.broadcastTelemetry(
                playbackState = "playing",
                position = pos,
                duration = 600,
                experienceId = "experience-uuid-999",
                batteryPercent = 87
            )
            kotlinx.coroutines.delay(500)
        }

        withTimeout(10000) {
            collectJob.join()
        }

        assertEquals(positions, receivedPositions.sorted())
    }
}
