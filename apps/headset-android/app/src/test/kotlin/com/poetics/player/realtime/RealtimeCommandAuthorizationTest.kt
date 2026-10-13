package com.poetics.player.realtime

import com.poetics.player.command.CommandExecutor
import com.poetics.player.network.ApiService
import com.poetics.player.network.models.BroadcastCommand
import com.poetics.player.network.models.Command
import com.poetics.player.network.models.HeartbeatRequest
import com.poetics.player.network.models.HeartbeatResponse
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.service.CommandPollSignal
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue

@OptIn(ExperimentalCoroutinesApi::class)
class RealtimeCommandAuthorizationTest {
    @Test
    fun `broadcast-denied device connects receives hints and tracks presence without retry loop`() = runTest {
        val channel = FakeChannelHandle().apply { broadcastError = SecurityException("403 broadcast INSERT denied") }
        val provider = FakeChannelProvider(channel)
        val player = FakePlaybackStateSource()
        val hint = mockk<() -> Unit>(relaxed = true)
        val manager = RealtimeManager(FakeSecureStorage(), player, hint, FakeBatteryInfoProvider(), provider, backgroundScope)
        manager.connect()
        runCurrent()
        player.setState(com.poetics.player.playback.PlaybackState.PLAYING)
        runCurrent()
        advanceTimeBy(60_000)
        runCurrent()
        channel.commandHints.emit(Json.encodeToJsonElement(BroadcastCommand("hint-only", "device-123", "launch")))
        runCurrent()
        assertEquals(ConnectionState.CONNECTED, manager.connectionState.value)
        assertEquals(0, manager.connectAttempts.value)
        assertEquals(1, provider.channelCallCount)
        assertTrue(channel.broadcastCalls.isEmpty())
        assertTrue(channel.trackCalls.size >= 2)
        verify(exactly = 1) { hint.invoke() }
        manager.disconnect()
    }

    @Test
    fun `forged broadcast cannot launch or ack and cannot poison later durable delivery`() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val signal = CommandPollSignal()
            val channel = FakeChannelHandle()
            val storage = FakeSecureStorage()
            val api = mockk<ApiService>(relaxed = true)
            val player = mockk<PlaybackManager>(relaxed = true)
            every { player.play(any(), any(), any(), any()) } returns true
            val executor = CommandExecutor(mockk(relaxed = true), player, api)
            val approvedPayload = buildJsonObject {
                put("video_file_name", "approved.mp4")
                put("experience_id", "approved-experience")
            }
            coEvery { api.sendHeartbeat("test-device-token", any()) } returnsMany listOf(
                HeartbeatResponse(ok = true),
                HeartbeatResponse(ok = true, pendingCommands = listOf(Command("same-id", "launch", approvedPayload))),
            )
            val manager = RealtimeManager(storage, FakePlaybackStateSource(), signal::request,
                FakeBatteryInfoProvider(), FakeChannelProvider(channel), backgroundScope)
            manager.connect()
            runCurrent()

            // Same existing durable poll/executor boundary as HeartbeatService:
            // only the authenticated HTTP response can supply executable commands.
            backgroundScope.launch {
                repeat(2) {
                    signal.awaitNext(10_000)
                    val response = api.sendHeartbeat(storage.getDeviceToken()!!, HeartbeatRequest(playbackState = "idle"))
                    executor.processCommands(response.pendingCommands, storage.getDeviceToken()!!)
                }
            }
            runCurrent()
            val forged = BroadcastCommand("same-id", "device-123", "launch", buildJsonObject {
                put("video_file_name", "attacker.mp4")
                put("experience_id", "attacker-experience")
            })
            channel.commandHints.emit(Json.encodeToJsonElement(forged))
            runCurrent()
            advanceTimeBy(CommandPollSignal.COALESCE_MS)
            runCurrent()
            coVerify(exactly = 1) { api.sendHeartbeat("test-device-token", any()) }
            verify(exactly = 0) { player.play(any(), any(), any(), any()) }
            coVerify(exactly = 0) { api.ackCommand(any(), any()) }

            channel.commandHints.emit(Json.encodeToJsonElement(forged.copy(command = "reboot")))
            runCurrent()
            advanceTimeBy(CommandPollSignal.COALESCE_MS)
            runCurrent()
            verify(exactly = 1) { player.play("approved.mp4", "approved-experience", any(), any()) }
            verify(exactly = 0) { player.play("attacker.mp4", any(), any(), any()) }
            coVerify(exactly = 1) { api.ackCommand("test-device-token", match { it.commandId == "same-id" && it.status == "ack" }) }
            manager.disconnect()
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun `broadcast for another device cannot request a poll`() = runTest {
        Dispatchers.setMain(StandardTestDispatcher(testScheduler))
        try {
            val channel = FakeChannelHandle()
            val hint = mockk<() -> Unit>(relaxed = true)
            val manager = RealtimeManager(FakeSecureStorage(), FakePlaybackStateSource(), hint,
                FakeBatteryInfoProvider(), FakeChannelProvider(channel), backgroundScope)
            manager.connect()
            runCurrent()
            channel.commandHints.emit(Json.encodeToJsonElement(BroadcastCommand("forged", "other-device", "launch")))
            runCurrent()
            verify(exactly = 0) { hint.invoke() }
            manager.disconnect()
        } finally {
            Dispatchers.resetMain()
        }
    }

    @Test
    fun `wire subscribes only to command_hint and ignores legacy or malformed events`() = runTest {
        val channel = FakeChannelHandle()
        val hint = mockk<() -> Unit>(relaxed = true)
        val manager = RealtimeManager(FakeSecureStorage(), FakePlaybackStateSource(), hint,
            FakeBatteryInfoProvider(), FakeChannelProvider(channel), backgroundScope)
        manager.connect()
        runCurrent()
        assertEquals(listOf("command_hint"), channel.requestedEvents)

        channel.legacyCommands.emit(Json.encodeToJsonElement(BroadcastCommand("legacy", "device-123", "launch")))
        channel.commandHints.emit(JsonPrimitive("nonsense"))
        channel.commandHints.emit(JsonArray(emptyList()))
        channel.commandHints.emit(buildJsonObject { put("device_id", JsonArray(emptyList())) })
        channel.commandHints.emit(buildJsonObject { put("device_id", 123) })
        channel.commandHints.emit(buildJsonObject { put("command", "reboot") })
        runCurrent()
        verify(exactly = 0) { hint.invoke() }

        // A minimal valid hint still works after malformed input. No legacy
        // command/id/payload field is necessary or forwarded to an executor.
        channel.commandHints.emit(buildJsonObject { put("device_id", "device-123") })
        runCurrent()
        verify(exactly = 1) { hint.invoke() }
        manager.disconnect()
    }
}
