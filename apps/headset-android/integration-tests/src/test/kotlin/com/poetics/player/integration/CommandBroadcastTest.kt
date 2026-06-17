package com.poetics.player.integration

import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.UUID

class CommandBroadcastTest : BaseIntegrationTest() {

    @Test
    fun testCommandBroadcast() = kotlinx.coroutines.runBlocking {
        assumeTrue(isConfigured, "Integration tests not configured in .env")

        val deviceId = device.pairResponse!!.deviceId
        val orgId = device.pairResponse!!.organizationId

        dashboard.joinChannel(orgId)
        device.joinChannel()

        // 1. Dashboard sends a command targeting our device
        val cmdId1 = UUID.randomUUID().toString()
        val payload1 = buildJsonObject {
            put("experience_id", "exp-id-1")
        }
        dashboard.sendCommand(
            commandId = cmdId1,
            deviceId = deviceId,
            command = "launch",
            payload = payload1
        )

        val receivedCmd1 = withTimeout(10000) {
            device.commandsReceived.first { it.id == cmdId1 }
        }
        assertEquals("launch", receivedCmd1.command)
        assertEquals(deviceId, receivedCmd1.deviceId)
        assertEquals(payload1, receivedCmd1.payload)

        // 2. Dashboard sends a command targeting a DIFFERENT device
        val cmdId2 = UUID.randomUUID().toString()
        val differentDeviceId = UUID.randomUUID().toString()
        dashboard.sendCommand(
            commandId = cmdId2,
            deviceId = differentDeviceId,
            command = "stop"
        )

        // Wait a short time then verify device has NOT received cmdId2
        // (it was addressed to a different device, so the filter should discard it)
        kotlinx.coroutines.delay(3000)

        val unexpectedCommands = mutableListOf<BroadcastCommand>()
        // Drain any buffered commands that arrived during the delay
        val drainJob = testScope.launch {
            device.commandsReceived.collect { unexpectedCommands.add(it) }
        }
        kotlinx.coroutines.delay(500) // let any pending emissions settle
        drainJob.cancel()

        assertTrue(
            unexpectedCommands.none { it.id == cmdId2 },
            "Device should NOT have received command $cmdId2 addressed to a different device, but got: $unexpectedCommands"
        )
    }
}
