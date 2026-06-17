package com.poetics.player.playback

import android.content.Context
import android.os.Process
import android.util.Log
import java.io.File

object IdleLobbyBridge {
    private const val TAG = "IdleLobbyBridge"
    private const val CLOSE_FILE_NAME = "idle-lobby-close.txt"
    private const val LOBBY_PID_FILE_NAME = "idle-lobby-pid.txt"
    private const val STATUS_FILE_NAME = "idle-lobby-status.txt"
    private const val CLOSE_START_GRACE_MS = 5_000L
    internal var processExistsChecker: (Int) -> Boolean = { pid -> File("/proc/$pid").exists() }

    data class LobbyStatus(
        val podId: String?,
        val connectionStatus: String,
        val kioskExperienceName: String?,
    )

    fun registerLobbyProcess(context: Context) {
        runCatching {
            lobbyPidFile(context).writeText(Process.myPid().toString())
        }.onFailure { error ->
            Log.w(TAG, "Failed to register idle lobby process", error)
        }
    }

    fun unregisterLobbyProcess(context: Context) {
        lobbyPidFile(context).delete()
    }

    fun isLobbyProcessRunning(context: Context): Boolean {
        val lobbyPid = readLobbyPid(context) ?: return false
        if (lobbyPid <= 0 || lobbyPid == Process.myPid()) {
            lobbyPidFile(context).delete()
            return false
        }
        if (!processExistsChecker(lobbyPid)) {
            Log.i(TAG, "Clearing stale idle lobby pid=$lobbyPid")
            lobbyPidFile(context).delete()
            return false
        }

        return true
    }

    fun terminateLobbyProcessIfRunning(context: Context) {
        val lobbyPid = readLobbyPid(context) ?: return

        if (lobbyPid <= 0 || lobbyPid == Process.myPid()) return
        if (!processExistsChecker(lobbyPid)) {
            lobbyPidFile(context).delete()
            return
        }

        runCatching {
            Log.i(TAG, "Terminating idle lobby process pid=$lobbyPid before playback launch")
            Process.killProcess(lobbyPid)
            lobbyPidFile(context).delete()
        }.onFailure { error ->
            Log.w(TAG, "Failed to terminate idle lobby process pid=$lobbyPid", error)
        }
    }

    fun clearCloseRequest(context: Context) {
        closeFile(context).delete()
    }

    fun requestClose(context: Context) {
        runCatching {
            val nowMs = System.currentTimeMillis()
            closeFile(context).writeText(nowMs.toString())
        }.onFailure { error ->
            Log.w(TAG, "Failed to request idle lobby close", error)
        }
    }

    fun shouldClose(context: Context, lobbyStartedAtMs: Long): Boolean {
        val closeRequestedAtMs = runCatching {
            closeFile(context).readText().trim().toLongOrNull()
        }.getOrNull() ?: return false

        return closeRequestedAtMs >= lobbyStartedAtMs - CLOSE_START_GRACE_MS
    }

    fun writeStatus(context: Context, status: LobbyStatus) {
        runCatching {
            statusFile(context).writeText(
                listOf(
                    status.podId.orEmpty(),
                    status.connectionStatus,
                    status.kioskExperienceName.orEmpty(),
                ).joinToString("\n")
            )
        }.onFailure { error ->
            Log.w(TAG, "Failed to write idle lobby status", error)
        }
    }

    fun readStatus(context: Context): LobbyStatus? {
        return runCatching {
            val lines = statusFile(context).readLines()
            LobbyStatus(
                podId = lines.getOrNull(0)?.ifBlank { null },
                connectionStatus = lines.getOrNull(1)?.ifBlank { null } ?: "Polling mode",
                kioskExperienceName = lines.getOrNull(2)?.ifBlank { null },
            )
        }.getOrNull()
    }

    private fun closeFile(context: Context): File {
        return File(context.filesDir, CLOSE_FILE_NAME)
    }

    private fun lobbyPidFile(context: Context): File {
        return File(context.filesDir, LOBBY_PID_FILE_NAME)
    }

    private fun statusFile(context: Context): File {
        return File(context.filesDir, STATUS_FILE_NAME)
    }

    private fun readLobbyPid(context: Context): Int? {
        return runCatching {
            lobbyPidFile(context).readText().trim().toIntOrNull()
        }.getOrNull()
    }
}