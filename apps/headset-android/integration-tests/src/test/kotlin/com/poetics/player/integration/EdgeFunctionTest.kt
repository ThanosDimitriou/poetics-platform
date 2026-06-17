package com.poetics.player.integration

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertNotNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test
import java.util.UUID

class EdgeFunctionTest : BaseIntegrationTest() {

    @Test
    fun testPairDeviceAndEndpoints() = kotlinx.coroutines.runBlocking {
        assumeTrue(isConfigured, "Integration tests not configured in .env")

        // 1. Verify pairing response has valid shape and realtime block
        val session = device.pairResponse
        assertNotNull(session, "Pair response should not be null after setup")
        assertNotNull(session!!.deviceId, "device_id should not be null")
        assertNotNull(session.organizationId, "organization_id should not be null")
        assertNotNull(session.deviceToken, "device_token should not be null")
        assertNotNull(session.realtime, "realtime session block should not be null")
        assertNotNull(session.realtime!!.accessToken, "realtime access_token should not be null")

        // 2. Verify heartbeat with valid token returns OK
        val request = HeartbeatRequest(
            batteryPercent = 95,
            isCharging = true,
            temperatureCelsius = 35.0f,
            playbackState = "idle"
        )
        val heartbeatResponse = device.heartbeat(request)
        assertTrue(heartbeatResponse.ok)
        assertNotNull(heartbeatResponse.realtimeTopic)

        // 3. Verify ack-command call is accepted
        val fakeCommandId = UUID.randomUUID().toString()
        val ackSuccess = device.ackCommand(fakeCommandId, "completed")
        assertTrue(ackSuccess, "ack-command should succeed")
    }
}
