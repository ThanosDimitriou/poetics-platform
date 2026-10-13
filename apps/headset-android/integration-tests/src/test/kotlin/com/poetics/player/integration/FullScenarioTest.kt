package com.poetics.player.integration

import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.UUID

class FullScenarioTest : BaseIntegrationTest() {

    @Test
    fun testFullWorkflowScenario() = kotlinx.coroutines.runBlocking {
        assumeTrue(isConfigured, "Integration tests not configured in .env")

        val deviceId = device.pairResponse!!.deviceId
        val orgId = device.pairResponse!!.organizationId

        // 1. Join topic
        dashboard.joinChannel(orgId)
        device.joinChannel()

        // Small delay to let both sides finish subscribing
        kotlinx.coroutines.delay(1000)

        // 2. Dashboard sees device presence (idle, battery=90)
        device.trackPresence("idle", battery = 90)
        val presence1 = withTimeout(15000) {
            dashboard.presenceReceived.first { list ->
                list.any { it.deviceId == deviceId && it.playbackState == "idle" && it.batteryPercent == 90 }
            }
        }.first { it.deviceId == deviceId && it.batteryPercent == 90 }
        assertEquals("idle", presence1.playbackState)
        assertEquals(90, presence1.batteryPercent)

        // 3. Dashboard sends "launch" command -> device receives it
        val launchCmdId = UUID.randomUUID().toString()
        val launchPayload = buildJsonObject {
            put("experience_id", "exp-123")
        }
        dashboard.enqueueCommand(
            organizationId = orgId,
            commandId = launchCmdId,
            deviceId = deviceId,
            command = "launch",
            payload = launchPayload
        )

        val receivedLaunch = withTimeout(10000) {
            device.commandsReceived.first { it.id == launchCmdId }
        }
        assertEquals("launch", receivedLaunch.command)
        assertEquals(launchPayload, receivedLaunch.payload)
        assertTrue(device.ackCommand(receivedLaunch.id, "ack"))

        // 4. Device updates presence to "playing" -> dashboard sees update
        device.trackPresence("playing", battery = 89)
        val presence2 = withTimeout(15000) {
            dashboard.presenceReceived.first { list ->
                list.any { it.deviceId == deviceId && it.playbackState == "playing" && it.batteryPercent == 89 }
            }
        }.first { it.deviceId == deviceId && it.batteryPercent == 89 }
        assertEquals("playing", presence2.playbackState)

        // 5. Device persists telemetry through authenticated heartbeat; dashboard reads DB.
        device.sendTelemetry(
            playbackState = "playing",
            position = 0,
            duration = 600,
            experienceId = null,
            batteryPercent = 89
        )
        val telemetry1 = dashboard.awaitDurableTelemetry(deviceId, 0)
        assertEquals(600, telemetry1.playbackDurationSeconds)

        // 6. Next HTTP telemetry update remains visible without device broadcast rights.
        device.sendTelemetry(
            playbackState = "playing",
            position = 5,
            duration = 600,
            experienceId = null,
            batteryPercent = 89
        )
        val telemetry2 = dashboard.awaitDurableTelemetry(deviceId, 5)
        assertEquals(5, telemetry2.playbackPositionSeconds)
        assertEquals(5, telemetry2.playbackPositionSeconds)

        // 7. Dashboard sends "stop" command -> device receives it
        val stopCmdId = UUID.randomUUID().toString()
        dashboard.enqueueCommand(
            organizationId = orgId,
            commandId = stopCmdId,
            deviceId = deviceId,
            command = "stop"
        )
        val receivedStop = withTimeout(10000) {
            device.commandsReceived.first { it.id == stopCmdId }
        }
        assertEquals("stop", receivedStop.command)
        assertTrue(device.ackCommand(receivedStop.id, "ack"))

        // 8. Device updates presence to "idle" -> dashboard sees update
        device.trackPresence("idle", battery = 88)
        val presence3 = withTimeout(10000) {
            dashboard.presenceReceived.first { list ->
                list.any { it.deviceId == deviceId && it.playbackState == "idle" && it.batteryPercent == 88 }
            }
        }.first { it.deviceId == deviceId && it.batteryPercent == 88 }
        assertEquals("idle", presence3.playbackState)

        // 9. Device leaves -> dashboard sees our presence removed
        //    Note: stale presence from prior connections may linger, so we verify
        //    our specific presence (battery=88) is no longer in the list.
        device.leave()
        val presenceListFinal = withTimeout(15000) {
            dashboard.presenceReceived.first { list ->
                list.none { it.deviceId == deviceId && it.batteryPercent == 88 }
            }
        }
        assertTrue(
            presenceListFinal.none { it.deviceId == deviceId && it.batteryPercent == 88 },
            "Device's active presence (battery=88) should be removed after leave"
        )
    }
}
