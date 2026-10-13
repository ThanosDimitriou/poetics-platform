package com.poetics.player.integration

import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.UUID

class CommandBroadcastTest : BaseIntegrationTest() {
    @Test
    fun `broadcast without durable row is only a hint and never executable`() = runTest {
        assumeTrue(isConfigured, "Local integration backend not configured")
        withContext(Dispatchers.IO) {
            val deviceId = device.pairResponse!!.deviceId
            dashboard.joinChannel(device.pairResponse!!.organizationId)
            device.joinChannel()
            val id = UUID.randomUUID().toString()
            val executable = async(start = CoroutineStart.UNDISPATCHED) {
                withTimeoutOrNull(2_000) { device.commandsReceived.first { it.id == id } }
            }
            val hint = async(start = CoroutineStart.UNDISPATCHED) {
                withTimeout(10_000) { device.commandHints.first() }
            }
            dashboard.sendCommand(id, deviceId, "launch", buildJsonObject { put("video_file_name", "forged.mp4") })
            hint.await()
            assertNull(executable.await())
            assertTrue(device.heartbeat(HeartbeatRequest(playbackState = "idle")).pendingCommands.none { it.id == id })
        }
    }

    @Test
    fun `durable command arrives through heartbeat after realtime hint`() = runTest {
        assumeTrue(isConfigured, "Local integration backend not configured")
        withContext(Dispatchers.IO) {
            val session = device.pairResponse!!
            dashboard.joinChannel(session.organizationId)
            device.joinChannel()
            val id = UUID.randomUUID().toString()
            val payload = buildJsonObject { put("level", 0.5) }
            val received = async(start = CoroutineStart.UNDISPATCHED) {
                withTimeout(10_000) { device.commandsReceived.first { it.id == id } }
            }
            dashboard.enqueueCommand(session.organizationId, id, session.deviceId, "set_volume", payload)
            val command = received.await()
            assertEquals("set_volume", command.command)
            assertEquals(payload, command.payload)
            assertTrue(device.ackCommand(command.id, "ack"))
        }
    }

    @Test
    fun `another device hint is ignored`() = runTest {
        assumeTrue(isConfigured, "Local integration backend not configured")
        withContext(Dispatchers.IO) {
            dashboard.joinChannel(device.pairResponse!!.organizationId)
            device.joinChannel()
            val hint = async(start = CoroutineStart.UNDISPATCHED) {
                withTimeoutOrNull(1_000) { device.commandHints.first() }
            }
            dashboard.sendCommand(UUID.randomUUID().toString(), UUID.randomUUID().toString(), "stop")
            assertNull(hint.await())
        }
    }
}
