package com.poetics.player.playback

import android.content.Context
import android.util.Log
import java.io.File

/**
 * Cross-process bridge for 360° video playback state.
 *
 * The ImmersivePlaybackActivity runs in a separate process (:vr),
 * so its ExoPlayer state isn't accessible to the HeartbeatService
 * in the main process. This bridge uses a simple file to share
 * playback position, duration, and state across processes.
 *
 * Format: "positionSeconds|durationSeconds|timestampMs|state"
 */
object VrPlaybackBridge {

    private const val TAG = "VrPlaybackBridge"
    private const val FILE_NAME = "vr_playback_state.txt"
    // Stale threshold — if the file hasn't been updated in 10s, consider playback stopped
    private const val STALE_THRESHOLD_MS = 10_000L

    data class BridgeData(
        val positionSeconds: Int,
        val durationSeconds: Int,
        val timestamp: Long,
        val state: PlaybackState
    )

    private fun bridgeFile(context: Context): File {
        return File(context.filesDir, FILE_NAME)
    }

    /**
     * Called from the :vr process to write current playback position and state.
     * Uses write-to-temp-then-rename for atomicity — prevents the main process
     * from reading a partially-written (truncated) file.
     */
    fun writeState(context: Context, positionSeconds: Int, durationSeconds: Int, state: PlaybackState) {
        try {
            val data = "$positionSeconds|$durationSeconds|${System.currentTimeMillis()}|${state.name}"
            val target = bridgeFile(context)
            val temp = File(target.parent, "${target.name}.tmp")
            temp.writeText(data)
            temp.renameTo(target)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to write state: ${e.message}")
        }
    }

    /**
     * Called from the main process to read playback position and state.
     */
    fun readPosition(context: Context): BridgeData? {
        try {
            val file = bridgeFile(context)
            if (!file.exists()) return null

            val parts = file.readText().trim().split("|")
            if (parts.size < 3) return null

            val position = parts[0].toIntOrNull() ?: return null
            val duration = parts[1].toIntOrNull() ?: return null
            val timestamp = parts[2].toLongOrNull() ?: return null

            val state = if (parts.size >= 4) {
                try {
                    PlaybackState.valueOf(parts[3])
                } catch (e: Exception) {
                    PlaybackState.PLAYING
                }
            } else {
                PlaybackState.PLAYING
            }

            // Check if data is fresh (within 10 seconds)
            if (System.currentTimeMillis() - timestamp > STALE_THRESHOLD_MS) {
                return null
            }

            return BridgeData(position, duration, timestamp, state)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to read position: ${e.message}")
            return null
        }
    }

    /**
     * Called when 360° playback ends to clean up the bridge file.
     */
    fun clear(context: Context) {
        try {
            bridgeFile(context).delete()
            commandFile(context).delete()
        } catch (e: Exception) {
            Log.w(TAG, "Failed to clear bridge: ${e.message}")
        }
    }

    // ── Cross-process command channel ──────────────────────

    private const val COMMAND_FILE_NAME = "vr_command.txt"

    private fun commandFile(context: Context): File {
        return File(context.filesDir, COMMAND_FILE_NAME)
    }

    /**
     * Called from the main process to send a command (pause/stop) to the :vr process.
     */
    fun writeCommand(context: Context, command: String) {
        try {
            commandFile(context).writeText(command)
            Log.d(TAG, "Command written: $command")
        } catch (e: Exception) {
            Log.w(TAG, "Failed to write command: ${e.message}")
        }
    }

    /**
     * Called from the :vr process to read and consume a pending command.
     * Returns the command string (e.g. "pause", "stop") or null if none pending.
     * The command file is deleted after reading (consume-once semantics).
     */
    fun readCommand(context: Context): String? {
        try {
            val file = commandFile(context)
            if (!file.exists()) return null
            val command = file.readText().trim()
            file.delete()
            if (command.isNotEmpty()) {
                Log.d(TAG, "Command consumed: $command")
                return command
            }
            return null
        } catch (e: Exception) {
            Log.w(TAG, "Failed to read command: ${e.message}")
            return null
        }
    }
}

