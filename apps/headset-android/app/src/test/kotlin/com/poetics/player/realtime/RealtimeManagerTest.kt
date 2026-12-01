package com.poetics.player.realtime

import app.cash.turbine.test
import com.poetics.player.playback.PlaybackState
import com.poetics.player.service.HeartbeatService
import io.mockk.mockk
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.runBlocking
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/**
 * Tests for [RealtimeManager] using hand-written fakes.
 *
 * The manager runs its background coroutines on a real [Dispatchers.Default] scope
 * (not the test dispatcher) so the telemetry ticker loop doesn't block tests.
 * We use [runBlocking] for the test body and brief [delay]s to let background
 * coroutines settle.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class RealtimeManagerTest {

    private lateinit var storage: FakeSecureStorage
    private lateinit var playback: FakePlaybackStateSource
    private lateinit var batteryProvider: FakeBatteryInfoProvider
    private lateinit var channelHandle: FakeChannelHandle
    private lateinit var channelProvider: FakeChannelProvider

    private lateinit var managerScope: CoroutineScope
    private lateinit var manager: RealtimeManager

    @BeforeEach
    fun setUp() {
        storage = FakeSecureStorage()
        playback = FakePlaybackStateSource()
        batteryProvider = FakeBatteryInfoProvider()
        channelHandle = FakeChannelHandle()
        channelProvider = FakeChannelProvider(channelHandle)

        HeartbeatService.realtimeActive = false

        managerScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

        manager = RealtimeManager(
            secureStorage = storage,
            playbackManager = playback,
            commandExecutor = mockk(relaxed = true),
            apiService = mockk(relaxed = true),
            batteryInfoProvider = batteryProvider,
            channelProvider = channelProvider,
            scope = managerScope,
        )
    }

    @AfterEach
    fun tearDown() {
        managerScope.cancel()
    }

    // ═══════════════════════════════════════════════════════════
    //  Gap #1 — Cold start / connect
    // ═══════════════════════════════════════════════════════════

    @Test
    fun `connect sets state to CONNECTED`() = runBlocking {
        manager.connect()
        assertEquals(ConnectionState.CONNECTED, manager.connectionState.value)
    }

    @Test
    fun `connect skips if already CONNECTED`() = runBlocking {
        manager.connect()
        manager.connect()
        assertEquals(1, channelProvider.channelCallCount)
    }

    @Test
    fun `connect imports session with correct credentials`() = runBlocking {
        manager.connect()
        assertEquals("access-token", channelProvider.importedAccessToken)
        assertEquals("access-token", storage.storedRtAccessToken)
        assertEquals("refresh-token", storage.storedRtRefreshToken)
        assertEquals(storage.rtExpiresAt, storage.storedRtExpiresAt)
        assertEquals("pods:org-789", storage.storedRtTopic)
    }

    @Test
    fun `connect applies realtime auth with imported access token`() = runBlocking {
        manager.connect()
        assertEquals("access-token", channelProvider.realtimeAuthToken)
    }

    @Test
    fun `connect persists refreshed realtime session when token is near expiry`() = runBlocking {
        val freshExpiresAt = (System.currentTimeMillis() / 1000) + 3_600
        storage.rtExpiresAt = (System.currentTimeMillis() / 1000) - 10
        channelProvider.importedSession = RealtimeSessionSnapshot(
            accessToken = "fresh-access-token",
            refreshToken = "fresh-refresh-token",
            expiresAt = freshExpiresAt,
        )

        manager.connect()

        assertEquals("fresh-access-token", channelProvider.realtimeAuthToken)
        assertEquals("fresh-access-token", storage.storedRtAccessToken)
        assertEquals("fresh-refresh-token", storage.storedRtRefreshToken)
        assertEquals(freshExpiresAt, storage.storedRtExpiresAt)
        assertEquals("pods:org-789", storage.storedRtTopic)
    }

    @Test
    fun `connect sets realtime auth before subscribe`() = runBlocking {
        manager.connect()

        val setAuthIndex = channelHandle.callOrder.indexOf("setRealtimeAuth")
        val subscribeIndex = channelHandle.callOrder.indexOf("subscribe")

        assertTrue(setAuthIndex >= 0)
        assertTrue(subscribeIndex >= 0)
        assertTrue(setAuthIndex < subscribeIndex)
    }

    @Test
    fun `connect creates channel with correct topic`() = runBlocking {
        manager.connect()
        assertEquals("pods:org-789", channelProvider.channelTopic)
    }

    @Test
    fun `connect prefers stored realtime topic over derived topic`() = runBlocking {
        storage.organizationId = "org-other"
        storage.rtTopic = "pods:org-789"

        manager.connect()

        assertEquals("pods:org-789", channelProvider.channelTopic)
    }

    @Test
    fun `connect passes device id as presence key`() = runBlocking {
        manager.connect()
        assertEquals("device-123", channelProvider.presenceKey)
    }

    @Test
    fun `connect subscribes to channel`() = runBlocking {
        manager.connect()
        assertTrue(channelHandle.subscribed)
    }

    @Test
    fun `connect sets UNAVAILABLE when no RT tokens`() = runBlocking {
        storage.rtAccessToken = null
        manager.connect()
        assertEquals(ConnectionState.UNAVAILABLE, manager.connectionState.value)
    }

    @Test
    fun `connect uses stored topic when organization ID is missing`() = runBlocking {
        storage.organizationId = null

        manager.connect()

        assertEquals(ConnectionState.CONNECTED, manager.connectionState.value)
        assertEquals("pods:org-789", channelProvider.channelTopic)
    }

    @Test
    fun `connect sets UNAVAILABLE when no topic source is available`() = runBlocking {
        storage.organizationId = null
        storage.rtTopic = null

        manager.connect()

        assertEquals(ConnectionState.UNAVAILABLE, manager.connectionState.value)
    }

    @Test
    fun `connect sets UNAVAILABLE when device id is missing`() = runBlocking {
        storage.deviceId = null

        manager.connect()

        assertEquals(ConnectionState.UNAVAILABLE, manager.connectionState.value)
    }

    @Test
    fun `connect sets HeartbeatService realtimeActive true`() = runBlocking {
        manager.connect()
        assertTrue(HeartbeatService.realtimeActive)
    }

    // ═══════════════════════════════════════════════════════════
    //  Gap #2 — RT auth failure
    // ═══════════════════════════════════════════════════════════

    @Test
    fun `connect emits realtimeAuthFailure on auth error`() = runBlocking {
        channelProvider.importError = RuntimeException("Unauthorized: JWT expired")

        manager.realtimeAuthFailure.test {
            manager.connect()
            assertEquals(Unit, awaitItem())
        }
        assertEquals(ConnectionState.DISCONNECTED, manager.connectionState.value)
    }

    @Test
    fun `connect emits realtimeAuthFailure on 403 error`() = runBlocking {
        channelProvider.importError = RuntimeException("HTTP 403 Forbidden")

        manager.realtimeAuthFailure.test {
            manager.connect()
            assertEquals(Unit, awaitItem())
        }
    }

    @Test
    fun `connect emits realtimeAuthFailure on token error`() = runBlocking {
        channelProvider.importError = RuntimeException("Token is expired or invalid")

        manager.realtimeAuthFailure.test {
            manager.connect()
            assertEquals(Unit, awaitItem())
        }
    }

    @Test
    fun `connect does NOT emit authFailure on generic error`() = runBlocking {
        channelProvider.importError = RuntimeException("Network timeout")

        manager.realtimeAuthFailure.test {
            manager.connect()
            expectNoEvents()
        }
        assertEquals(ConnectionState.DISCONNECTED, manager.connectionState.value)
    }

    @Test
    fun `connect emits auth failure when realtime setAuth fails`() = runBlocking {
        channelProvider.setAuthError = RuntimeException("Unauthorized: stale realtime auth")

        manager.realtimeAuthFailure.test {
            manager.connect()
            assertEquals(Unit, awaitItem())
        }
        assertEquals(ConnectionState.DISCONNECTED, manager.connectionState.value)
    }

    // ═══════════════════════════════════════════════════════════
    //  Gap #4 — Screen off/on
    // ═══════════════════════════════════════════════════════════

    @Test
    fun `disconnect resets state to DISCONNECTED`() = runBlocking {
        manager.connect()
        manager.disconnect()
        assertEquals(ConnectionState.DISCONNECTED, manager.connectionState.value)
    }

    @Test
    fun `disconnect sets HeartbeatService realtimeActive false`() = runBlocking {
        manager.connect()
        assertTrue(HeartbeatService.realtimeActive)
        manager.disconnect()
        assertEquals(false, HeartbeatService.realtimeActive)
    }

    @Test
    fun `onScreenOff calls disconnect`() = runBlocking {
        manager.connect()
        manager.onScreenOff()
        assertEquals(ConnectionState.DISCONNECTED, manager.connectionState.value)
    }

    @Test
    fun `onScreenOn calls connect`() = runBlocking {
        manager.onScreenOn()
        assertEquals(ConnectionState.CONNECTED, manager.connectionState.value)
    }

    // ═══════════════════════════════════════════════════════════
    //  Gap #5 — Presence auto-update
    // ═══════════════════════════════════════════════════════════

    @Test
    fun `presence is tracked on connect`() = runBlocking {
        manager.connect()
        delay(100) // let background coroutines settle
        assertTrue(channelHandle.trackCalls.isNotEmpty())
    }

    @Test
    fun `presence re-tracks on playback state change`() = runBlocking {
        manager.connect()
        delay(100)
        val initialTrackCount = channelHandle.trackCalls.size

        playback.setState(PlaybackState.PLAYING)
        delay(200)

        assertTrue(channelHandle.trackCalls.size > initialTrackCount)
    }

    @Test
    fun `presence includes device_id and playback_state`() = runBlocking {
        manager.connect()
        delay(100)

        val tracked = channelHandle.trackCalls.last()
        assertEquals("device-123", tracked["device_id"].toString().trim('"'))
        assertEquals("idle", tracked["playback_state"].toString().trim('"'))
    }

    // ═══════════════════════════════════════════════════════════
    //  Gap #6 — Battery fields in telemetry
    // ═══════════════════════════════════════════════════════════

    @Test
    fun `battery provider is called during connect`() = runBlocking {
        manager.connect()
        delay(100)
        assertTrue(batteryProvider.callCount > 0)
    }

    // ═══════════════════════════════════════════════════════════
    //  Gap #7 — Reactive telemetry
    // ═══════════════════════════════════════════════════════════

    @Test
    fun `telemetry broadcasts on state change`() = runBlocking {
        manager.connect()
        delay(100)

        playback.setState(PlaybackState.PLAYING)
        delay(200)

        val telemetry = channelHandle.broadcastCalls.filter { it.first == "telemetry" }
        assertTrue(telemetry.isNotEmpty())
    }

    @Test
    fun `telemetry payload includes battery fields`() = runBlocking {
        batteryProvider.isCharging = true
        batteryProvider.temperatureCelsius = 35.5f

        manager.connect()
        delay(100)

        playback.setState(PlaybackState.PLAYING)
        delay(200)

        val payload = channelHandle.broadcastCalls
            .filter { it.first == "telemetry" }
            .last().second.toString()

        assertTrue(payload.contains("is_charging"))
        assertTrue(payload.contains("temperature_celsius"))
    }

    @Test
    fun `telemetry payload includes active playback fields while loading`() = runBlocking {
        playback.setExperienceId("exp-everest")
        playback.setPosition(12)
        playback.setDuration(360)

        manager.connect()
        delay(100)

        playback.setState(PlaybackState.LOADING)
        delay(200)

        val payload = channelHandle.broadcastCalls
            .filter { it.first == "telemetry" }
            .last().second.toString()

        assertTrue(payload.contains("pod_id"))
        assertTrue(payload.contains("current_experience_id"))
        assertTrue(payload.contains("exp-everest"))
        assertTrue(payload.contains("playback_position_seconds"))
        assertTrue(payload.contains("playback_duration_seconds"))
    }

    @Test
    fun `presence includes active playback fields`() = runBlocking {
        playback.setExperienceId("exp-feather")
        playback.setPosition(7)
        playback.setDuration(180)
        playback.setState(PlaybackState.PLAYING)

        manager.connect()
        delay(100)

        val tracked = channelHandle.trackCalls.last().toString()

        assertTrue(tracked.contains("current_experience_id"))
        assertTrue(tracked.contains("exp-feather"))
        assertTrue(tracked.contains("playback_position_seconds"))
        assertTrue(tracked.contains("playback_duration_seconds"))
    }

    // ═══════════════════════════════════════════════════════════
    //  Gap #8 — Battery crash fix (no Application() constructor)
    // ═══════════════════════════════════════════════════════════

    @Test
    fun `battery info retrieval does not crash with injected provider`() = runBlocking {
        batteryProvider.percent = 85
        manager.connect()
        assertEquals(ConnectionState.CONNECTED, manager.connectionState.value)
        assertTrue(batteryProvider.callCount > 0)
    }

    @Test
    fun `battery provider returning nulls does not crash`() = runBlocking {
        batteryProvider.percent = null
        batteryProvider.isCharging = null
        batteryProvider.temperatureCelsius = null

        manager.connect()
        assertEquals(ConnectionState.CONNECTED, manager.connectionState.value)
    }

    @Test
    fun `telemetry omits unknown optional fields`() = runBlocking {
        storage.podId = null
        batteryProvider.percent = null
        batteryProvider.isCharging = null
        batteryProvider.temperatureCelsius = null

        manager.connect()
        delay(100)

        playback.setState(PlaybackState.PLAYING)
        delay(200)

        val payload = channelHandle.broadcastCalls
            .filter { it.first == "telemetry" }
            .last().second.toString()

        assertTrue("battery_percent" !in payload)
        assertTrue("is_charging" !in payload)
        assertTrue("temperature_celsius" !in payload)
        assertTrue("pod_id" !in payload)
    }
}
