package com.poetics.player.command

import com.poetics.player.data.SecureStorage
import com.poetics.player.network.ApiService
import com.poetics.player.network.models.AckRequest
import com.poetics.player.network.models.Command
import com.poetics.player.playback.PlaybackManager
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock

class CommandExecutor(
    private val playbackManager: PlaybackManager,
    private val apiService: ApiService,
    private val secureStorage: SecureStorage,
) {
    private val commandIds = linkedSetOf<String>()
    private val mutex = Mutex()

    suspend fun execute(command: Command) {
        val shouldRun = mutex.withLock {
            if (commandIds.contains(command.id)) {
                false
            } else {
                commandIds += command.id
                if (commandIds.size > 100) {
                    commandIds.remove(commandIds.first())
                }
                true
            }
        }

        if (!shouldRun) {
            return
        }

        val deviceToken = secureStorage.getDeviceToken() ?: return
        try {
            when (command.command) {
                "launch" -> {
                    val mediaUrl = command.payload?.get("media_url")?.toString()?.trim('"')
                        ?: command.payload?.get("video_url")?.toString()?.trim('"')
                        ?: throw IllegalArgumentException("launch requires media_url or video_url")
                    val experienceId = command.payload["experience_id"]?.toString()?.trim('"')
                    playbackManager.launch(mediaUrl, experienceId)
                }
                "pause" -> playbackManager.pause()
                "stop" -> playbackManager.stop()
            }
            apiService.ackCommand(deviceToken, AckRequest(commandId = command.id, status = "ack"))
        } catch (error: Exception) {
            apiService.ackCommand(
                deviceToken,
                AckRequest(commandId = command.id, status = "failed", error = error.message)
            )
        }
    }
}