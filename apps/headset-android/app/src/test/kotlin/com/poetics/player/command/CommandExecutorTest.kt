package com.poetics.player.command

import com.poetics.player.network.ApiService
import com.poetics.player.network.models.AckRequest
import com.poetics.player.network.models.Command
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.playback.PlaybackState
import io.mockk.coEvery
import io.mockk.coVerify
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/**
 * Tests for [CommandExecutor] — verifies command dispatch, dedup, ack, and error handling.
 * These run on the local JVM with MockK fakes for PlaybackManager and ApiService.
 */
class CommandExecutorTest {

    private lateinit var playbackManager: PlaybackManager
    private lateinit var apiService: ApiService
    private lateinit var executor: CommandExecutor

    private val deviceToken = "test-device-token"

    @BeforeEach
    fun setUp() {
        playbackManager = mockk(relaxed = true)
        apiService = mockk(relaxed = true)

        // Default playback state
        every { playbackManager.playbackState } returns MutableStateFlow(PlaybackState.IDLE)

        // Mock the ack call to succeed silently
        coEvery { apiService.ackCommand(any(), any()) } returns Unit

        // Use mockk context — CommandExecutor needs Context for AudioManager (set_volume)
        // but we won't test set_volume since it needs a real AudioManager. Provide a relaxed mock.
        val context = mockk<android.content.Context>(relaxed = true)
        executor = CommandExecutor(context, playbackManager, apiService)
    }

    // ── Launch command ─────────────────────────────────────

    @Test
    fun `launch command calls playbackManager play and acks`() = runTest {
        every { playbackManager.play("test.mp4", "exp-1", SubtitlePreferences(), emptyList()) } returns true

        val cmd = Command(
            id = "cmd-1",
            command = "launch",
            payload = JsonObject(mapOf(
                "video_file_name" to JsonPrimitive("test.mp4"),
                "experience_id" to JsonPrimitive("exp-1"),
            )),
        )

        executor.executeAndAck(cmd, deviceToken)

        verify { playbackManager.play("test.mp4", "exp-1", SubtitlePreferences(), emptyList()) }
        coVerify { apiService.ackCommand(deviceToken, match { it.commandId == "cmd-1" && it.status == "ack" }) }
    }

    @Test
    fun `launch command forwards subtitle preferences`() = runTest {
        every {
            playbackManager.play("test.mp4", "exp-1", SubtitlePreferences(enabled = true, language = "es"), emptyList())
        } returns true

        val cmd = Command(
            id = "cmd-subtitles",
            command = "launch",
            payload = JsonObject(mapOf(
                "video_file_name" to JsonPrimitive("test.mp4"),
                "experience_id" to JsonPrimitive("exp-1"),
                "subtitles" to JsonObject(mapOf(
                    "enabled" to JsonPrimitive(true),
                    "language" to JsonPrimitive("es"),
                )),
            )),
        )

        executor.executeAndAck(cmd, deviceToken)

        verify {
            playbackManager.play("test.mp4", "exp-1", SubtitlePreferences(enabled = true, language = "es"), emptyList())
        }
        coVerify { apiService.ackCommand(deviceToken, match { it.commandId == "cmd-subtitles" && it.status == "ack" }) }
    }

    @Test
    fun `launch command forwards intro video file names`() = runTest {
        every {
            playbackManager.play(
                "test.mp4",
                "exp-1",
                SubtitlePreferences(),
                listOf("intro-a.mp4", "intro-b.mp4"),
            )
        } returns true

        val cmd = Command(
            id = "cmd-intros",
            command = "launch",
            payload = JsonObject(mapOf(
                "video_file_name" to JsonPrimitive("test.mp4"),
                "experience_id" to JsonPrimitive("exp-1"),
                "intro_video_file_names" to JsonArray(listOf(
                    JsonPrimitive("intro-a.mp4"),
                    JsonPrimitive("intro-b.mp4"),
                )),
            )),
        )

        executor.executeAndAck(cmd, deviceToken)

        verify {
            playbackManager.play(
                "test.mp4",
                "exp-1",
                SubtitlePreferences(),
                listOf("intro-a.mp4", "intro-b.mp4"),
            )
        }
        coVerify { apiService.ackCommand(deviceToken, match { it.commandId == "cmd-intros" && it.status == "ack" }) }
    }

    @Test
    fun `launch with missing payload returns failed`() = runTest {
        val cmd = Command(id = "cmd-2", command = "launch", payload = null)

        executor.executeAndAck(cmd, deviceToken)

        coVerify { apiService.ackCommand(deviceToken, match { it.commandId == "cmd-2" && it.status == "failed" }) }
    }

    @Test
    fun `launch with missing video_file_name returns failed`() = runTest {
        val cmd = Command(
            id = "cmd-3",
            command = "launch",
            payload = JsonObject(mapOf("experience_id" to JsonPrimitive("exp-1"))),
        )

        executor.executeAndAck(cmd, deviceToken)

        coVerify { apiService.ackCommand(deviceToken, match { it.status == "failed" }) }
    }

    // ── Stop command ───────────────────────────────────────

    @Test
    fun `stop command calls playbackManager stop and acks`() = runTest {
        val cmd = Command(id = "cmd-4", command = "stop")

        executor.executeAndAck(cmd, deviceToken)

        verify { playbackManager.stop() }
        coVerify { apiService.ackCommand(deviceToken, match { it.status == "ack" }) }
    }

    // ── Pause command ──────────────────────────────────────

    @Test
    fun `pause command acks when playback is active`() = runTest {
        every { playbackManager.pause() } returns true

        val cmd = Command(id = "cmd-5", command = "pause")
        executor.executeAndAck(cmd, deviceToken)

        verify { playbackManager.pause() }
        coVerify { apiService.ackCommand(deviceToken, match { it.status == "ack" }) }
    }

    @Test
    fun `pause when nothing playing returns failed`() = runTest {
        every { playbackManager.pause() } returns false

        val cmd = Command(id = "cmd-6", command = "pause")
        executor.executeAndAck(cmd, deviceToken)

        coVerify { apiService.ackCommand(deviceToken, match { it.status == "failed" }) }
    }

    // ── Unknown command ────────────────────────────────────

    @Test
    fun `unknown command returns failed`() = runTest {
        val cmd = Command(id = "cmd-7", command = "fly_to_moon")

        executor.executeAndAck(cmd, deviceToken)

        coVerify {
            apiService.ackCommand(deviceToken, match {
                it.status == "failed" && it.error?.contains("Unknown command") == true
            })
        }
    }

    // ── Deduplication ──────────────────────────────────────

    @Test
    fun `duplicate command re-acks without re-executing`() = runTest {
        every { playbackManager.play("test.mp4", "exp-1", SubtitlePreferences(), emptyList()) } returns true

        val cmd = Command(
            id = "cmd-dup",
            command = "launch",
            payload = JsonObject(mapOf(
                "video_file_name" to JsonPrimitive("test.mp4"),
                "experience_id" to JsonPrimitive("exp-1"),
            )),
        )

        // Execute first time
        executor.executeAndAck(cmd, deviceToken)
        // Execute second time (same ID)
        executor.executeAndAck(cmd, deviceToken)

        // play() should only be called once
        verify(exactly = 1) { playbackManager.play("test.mp4", "exp-1", SubtitlePreferences(), emptyList()) }
        // ack should be called twice (once per invocation)
        coVerify(exactly = 2) { apiService.ackCommand(deviceToken, match { it.commandId == "cmd-dup" }) }
    }

    // ── processCommands ordering ───────────────────────────

    @Test
    fun `duplicate failed command preserves failed acknowledgement`() = runTest {
        val command = Command(id = "failed-duplicate", command = "launch", payload = null)
        executor.executeAndAck(command, deviceToken)
        executor.executeAndAck(command, deviceToken)

        coVerify(exactly = 2) {
            apiService.ackCommand(deviceToken, match {
                it.commandId == command.id && it.status == "failed" && it.error == "Missing payload"
            })
        }
    }

    @Test
    fun `duplicate oldest command does not evict itself at history capacity`() = runTest {
        repeat(100) { executor.executeAndAck(Command(id = "stop-$it", command = "stop"), deviceToken) }
        executor.executeAndAck(Command(id = "stop-0", command = "stop"), deviceToken)

        verify(exactly = 100) { playbackManager.stop() }
    }

    @Test
    fun `processCommands sorts by requested_at`() = runTest {
        val cmdA = Command(id = "a", command = "stop", requestedAt = "2026-01-01T00:00:02Z")
        val cmdB = Command(id = "b", command = "stop", requestedAt = "2026-01-01T00:00:01Z")

        // Capture ack requests in order
        val captured = mutableListOf<AckRequest>()
        coEvery { apiService.ackCommand(any(), capture(captured)) } returns Unit

        executor.processCommands(listOf(cmdA, cmdB), deviceToken)

        // b should be acked first (earlier requested_at), then a
        assertEquals(2, captured.size)
        assertEquals("b", captured[0].commandId)
        assertEquals("a", captured[1].commandId)
    }
}
