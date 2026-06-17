package com.poetics.player.playback

import android.content.Context
import android.os.Process
import io.mockk.every
import io.mockk.mockkStatic
import io.mockk.mockk
import io.mockk.unmockkStatic
import io.mockk.verify
import java.nio.file.Files
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Test

class IdleLobbyBridgeTest {

    @AfterEach
    fun tearDown() {
        unmockkStatic(Process::class)
        IdleLobbyBridge.processExistsChecker = { pid -> java.io.File("/proc/$pid").exists() }
    }

    @Test
    fun `close request only applies to active lobby session`() {
        val workDir = Files.createTempDirectory("idle-lobby-bridge").toFile()
        val context = mockk<Context>()
        every { context.filesDir } returns workDir

        val lobbyStartedBeforeClose = System.currentTimeMillis()
        IdleLobbyBridge.requestClose(context)

        assertTrue(IdleLobbyBridge.shouldClose(context, lobbyStartedBeforeClose))
        assertTrue(IdleLobbyBridge.shouldClose(context, System.currentTimeMillis() + 1_000L))
        assertFalse(IdleLobbyBridge.shouldClose(context, System.currentTimeMillis() + 10_000L))

        IdleLobbyBridge.clearCloseRequest(context)
        assertFalse(IdleLobbyBridge.shouldClose(context, lobbyStartedBeforeClose))
    }

    @Test
    fun `terminates registered lobby process before playback`() {
        mockkStatic(Process::class)
        every { Process.myPid() } returns 100
        every { Process.killProcess(any()) } returns Unit
        IdleLobbyBridge.processExistsChecker = { pid -> pid == 200 }

        val workDir = Files.createTempDirectory("idle-lobby-process").toFile()
        val context = mockk<Context>()
        every { context.filesDir } returns workDir

        workDir.resolve("idle-lobby-pid.txt").writeText("200")

        IdleLobbyBridge.terminateLobbyProcessIfRunning(context)

        verify { Process.killProcess(200) }
        assertFalse(workDir.resolve("idle-lobby-pid.txt").exists())
    }

    @Test
    fun `stale lobby pid file does not block launch`() {
        val workDir = Files.createTempDirectory("idle-lobby-stale-pid").toFile()
        val context = mockk<Context>()
        every { context.filesDir } returns workDir

        workDir.resolve("idle-lobby-pid.txt").writeText("999999")

        assertFalse(IdleLobbyBridge.isLobbyProcessRunning(context))
        assertFalse(workDir.resolve("idle-lobby-pid.txt").exists())
    }

    @Test
    fun `status round trips through bridge file`() {
        val workDir = Files.createTempDirectory("idle-lobby-status").toFile()
        val context = mockk<Context>()
        every { context.filesDir } returns workDir

        val status = IdleLobbyBridge.LobbyStatus(
            podId = "POD12345",
            connectionStatus = "Live connected",
            kioskExperienceName = "Everest",
        )

        IdleLobbyBridge.writeStatus(context, status)

        assertTrue(IdleLobbyBridge.readStatus(context) == status)
    }
}