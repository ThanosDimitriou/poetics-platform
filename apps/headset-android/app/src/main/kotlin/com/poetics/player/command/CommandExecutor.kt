package com.poetics.player.command

import android.content.Context
import android.media.AudioManager
import android.util.Log
import com.poetics.player.network.ApiService
import com.poetics.player.network.models.AckRequest
import com.poetics.player.network.models.Command
import com.poetics.player.network.models.SubtitlePreferences
import com.poetics.player.playback.PlaybackManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.float
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.util.Collections

/**
 * Executes commands received from heartbeat polling or Realtime broadcast.
 *
 * Responsibilities:
 *   - Deduplicates by command_id (in-memory set of recently executed IDs)
 *   - Dispatches to the appropriate handler (launch, stop, pause, reboot, set_volume)
 *   - Acks each command individually via the API
 *
 * Idempotency rule (§5): if the same command_id arrives twice (heartbeat + realtime),
 * execute once and ack twice — the second ack is a no-op server-side.
 */
class CommandExecutor(
    private val context: Context,
    private val playbackManager: PlaybackManager,
    private val apiService: ApiService,
) {

    // Recently executed command IDs — prevents double-execution.
    // Bounded to last 100 to avoid unbounded growth.
    private val executedIds: MutableSet<String> = Collections.synchronizedSet(
        object : LinkedHashSet<String>() {
            override fun add(element: String): Boolean {
                if (size >= MAX_HISTORY) {
                    val first = iterator().next()
                    remove(first)
                }
                return super.add(element)
            }
        }
    )

    /**
     * Process a list of commands in `requested_at` order (§5).
     * Acks each one individually.
     */
    suspend fun processCommands(
        commands: List<Command>,
        deviceToken: String,
    ) {
        // Sort by requested_at to respect ordering
        val sorted = commands.sortedBy { it.requestedAt ?: "" }
        for (cmd in sorted) {
            executeAndAck(cmd, deviceToken)
        }
    }

    suspend fun ackCommandsWithoutExecution(
        commands: List<Command>,
        deviceToken: String,
    ) {
        for (command in commands) {
            executedIds.add(command.id)
            Log.i(TAG, "Acking command without execution: ${command.command} (${command.id})")
            ack(command.id, "ack", null, deviceToken)
        }
    }

    /**
     * Execute a single command and ack it.
     * If already executed (dedup), just re-ack without re-executing.
     */
    suspend fun executeAndAck(command: Command, deviceToken: String) {
        val alreadyExecuted = !executedIds.add(command.id)

        if (alreadyExecuted) {
            Log.d(TAG, "Command ${command.id} already executed, re-acking only")
            ack(command.id, "ack", null, deviceToken)
            return
        }

        Log.i(TAG, "Executing command: ${command.command} (${command.id})")

        val result = try {
            when (command.command) {
                "launch"     -> handleLaunch(command.payload)
                "stop"       -> handleStop()
                "pause"      -> handlePause()
                "resume"     -> handleResume()
                "reboot"     -> handleReboot()
                "set_volume" -> handleSetVolume(command.payload)
                else -> {
                    Log.w(TAG, "Unknown command: ${command.command}")
                    CommandResult.Failed("Unknown command: ${command.command}")
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Command ${command.command} threw", e)
            CommandResult.Failed(e.message ?: "Internal error")
        }

        when (result) {
            is CommandResult.Success -> ack(command.id, "ack", null, deviceToken)
            is CommandResult.Failed  -> ack(command.id, "failed", result.error, deviceToken)
        }
    }

    // ── Command handlers ────────────────────────────────────

    private fun handleLaunch(payload: JsonObject?): CommandResult {
        if (payload == null) return CommandResult.Failed("Missing payload")

        val videoFileName = payload["video_file_name"]?.jsonPrimitive?.content
            ?: return CommandResult.Failed("Missing video_file_name in payload")

        val experienceId = payload["experience_id"]?.jsonPrimitive?.content
            ?: return CommandResult.Failed("Missing experience_id in payload")

        val introVideoFileNames = (payload["intro_video_file_names"] as? JsonArray)
            ?.mapNotNull { it.jsonPrimitive.contentOrNull }
            ?: emptyList()

        Log.i(
            TAG,
            "Launch payload video=$videoFileName experienceId=$experienceId introVideoFileNames=$introVideoFileNames",
        )

        val started = playbackManager.play(
            videoFileName = videoFileName,
            experienceId = experienceId,
            subtitlePreferences = subtitlePreferencesFrom(payload),
            introVideoFileNames = introVideoFileNames,
        )
        return if (started) {
            CommandResult.Success
        } else {
            CommandResult.Failed("Video not found: $videoFileName")
        }
    }

    private fun handleStop(): CommandResult {
        playbackManager.stop()
        return CommandResult.Success
    }

    private fun handlePause(): CommandResult {
        val paused = playbackManager.pause()
        return if (paused) {
            CommandResult.Success
        } else {
            CommandResult.Failed("Nothing to pause or pause not supported")
        }
    }

    private fun handleResume(): CommandResult {
        val resumed = playbackManager.resume()
        return if (resumed) {
            CommandResult.Success
        } else {
            CommandResult.Failed("Nothing to resume or resume not supported")
        }
    }

    private fun handleReboot(): CommandResult {
        // Reboot requires device-owner (MDM). Try PowerManager.
        return try {
            val pm = context.getSystemService(Context.POWER_SERVICE) as android.os.PowerManager
            pm.reboot(null)
            CommandResult.Success // Won't actually reach here — device reboots
        } catch (e: SecurityException) {
            CommandResult.Failed("Reboot not permitted")
        } catch (e: Exception) {
            CommandResult.Failed("Reboot failed: ${e.message}")
        }
    }

    private fun handleSetVolume(payload: JsonObject?): CommandResult {
        if (payload == null) return CommandResult.Failed("Missing payload")

        val level = payload["level"]?.jsonPrimitive?.float
            ?: return CommandResult.Failed("Missing 'level' in set_volume payload")

        val clampedLevel = level.coerceIn(0f, 1f)

        val audioManager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager
        val maxVolume = audioManager.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val targetVolume = (clampedLevel * maxVolume).toInt()

        audioManager.setStreamVolume(
            AudioManager.STREAM_MUSIC,
            targetVolume,
            0 // no flags — no UI toast
        )

        Log.i(TAG, "Volume set to $targetVolume / $maxVolume (level=$clampedLevel)")
        return CommandResult.Success
    }

    // ── Ack ─────────────────────────────────────────────────

    private suspend fun ack(
        commandId: String,
        status: String,
        error: String?,
        deviceToken: String,
    ) {
        try {
            withContext(NonCancellable) {
                apiService.ackCommand(
                    deviceToken = deviceToken,
                    request = AckRequest(
                        commandId = commandId,
                        status = status,
                        error = error,
                    )
                )
            }
            Log.d(TAG, "Acked $commandId as $status")
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Failed to ack command $commandId", e)
            // Don't throw — command was already executed; ack failure is non-fatal
        }
    }

    companion object {
        private const val TAG = "CommandExecutor"
        private const val MAX_HISTORY = 100

        private fun subtitlePreferencesFrom(payload: JsonObject): SubtitlePreferences {
            val subtitles = payload["subtitles"]?.jsonObject ?: return SubtitlePreferences()
            val enabled = subtitles["enabled"]?.jsonPrimitive?.contentOrNull?.toBooleanStrictOrNull() ?: false
            val language = subtitles["language"]?.jsonPrimitive?.contentOrNull
            return SubtitlePreferences(enabled = enabled, language = language)
        }
    }
}

private sealed class CommandResult {
    data object Success : CommandResult()
    data class Failed(val error: String) : CommandResult()
}
