package com.poetics.player.integration

import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.withTimeout
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Assumptions.assumeTrue
import org.junit.jupiter.api.Test

class PresenceIntegrationTest : BaseIntegrationTest() {

    @Test
    fun testPresenceTracking() = kotlinx.coroutines.runBlocking {
        assumeTrue(isConfigured, "Integration tests not configured in .env")

        val deviceId = device.pairResponse!!.deviceId
        val orgId = device.pairResponse!!.organizationId

        // Join channel
        dashboard.joinChannel(orgId)
        device.joinChannel()

        // Small delay to let both sides finish subscribing
        delay(1000)

        // 1. Device joins — dashboard sees presence
        //    Note: Supabase may have stale presence entries from prior connections,
        //    so we filter by the exact battery value we track and select that specific entry.
        device.trackPresence("idle", battery = 78)

        val devicePresence1 = withTimeout(15000) {
            dashboard.presenceReceived.first { list ->
                list.any { it.deviceId == deviceId && it.playbackState == "idle" && it.batteryPercent == 78 }
            }
        }.first { it.deviceId == deviceId && it.batteryPercent == 78 }
        assertEquals("idle", devicePresence1.playbackState)
        assertEquals(78, devicePresence1.batteryPercent)

        // 2. Device updates state — dashboard sees update
        device.trackPresence("playing", battery = 75)

        val devicePresence2 = withTimeout(15000) {
            dashboard.presenceReceived.first { list ->
                list.any { it.deviceId == deviceId && it.playbackState == "playing" && it.batteryPercent == 75 }
            }
        }.first { it.deviceId == deviceId && it.batteryPercent == 75 }
        assertEquals("playing", devicePresence2.playbackState)
        assertEquals(75, devicePresence2.batteryPercent)

        // 3. Device leaves — the current connection's presence entry is removed.
        //    Note: stale presence from prior connections may linger, so we verify
        //    that our specific presence (battery=75) is no longer in the list.
        device.leave()

        val presenceList3 = withTimeout(15000) {
            dashboard.presenceReceived.first { list ->
                list.none { it.deviceId == deviceId && it.batteryPercent == 75 }
            }
        }
        assertTrue(
            presenceList3.none { it.deviceId == deviceId && it.batteryPercent == 75 },
            "Device's active presence (battery=75) should be removed after leave"
        )
    }
}
