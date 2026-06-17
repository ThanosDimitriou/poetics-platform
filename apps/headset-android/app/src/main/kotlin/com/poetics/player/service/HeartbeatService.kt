package com.poetics.player.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.lifecycle.LifecycleService
import androidx.lifecycle.lifecycleScope
import com.poetics.player.Constants
import com.poetics.player.R
import com.poetics.player.command.CommandExecutor
import com.poetics.player.data.SecureStorage
import com.poetics.player.network.ApiService
import com.poetics.player.network.models.HeartbeatRequest
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.realtime.RealtimeManager
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

class HeartbeatService : LifecycleService() {
    private lateinit var secureStorage: SecureStorage
    private lateinit var apiService: ApiService
    private lateinit var playbackManager: PlaybackManager
    private lateinit var commandExecutor: CommandExecutor
    private lateinit var realtimeManager: RealtimeManager
    private var loopJob: Job? = null

    override fun onCreate() {
        super.onCreate()
        secureStorage = SecureStorage(this)
        apiService = ApiService()
        playbackManager = PlaybackManager(this)
        commandExecutor = CommandExecutor(playbackManager, apiService, secureStorage)
        realtimeManager = RealtimeManager(secureStorage, playbackManager, commandExecutor)

        createNotificationChannel()
        startForeground(NOTIFICATION_ID, buildNotification())
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        loopJob?.cancel()
        loopJob = lifecycleScope.launch {
            try {
                realtimeManager.connect()
            } catch (_: Exception) {
            }

            while (isActive) {
                val deviceToken = secureStorage.getDeviceToken()
                if (deviceToken == null) {
                    stopSelf()
                    return@launch
                }

                playbackManager.updatePosition()
                val response = apiService.sendHeartbeat(
                    deviceToken,
                    HeartbeatRequest(
                        playbackState = playbackManager.playbackState.value.wireValue,
                        playbackPositionSeconds = playbackManager.positionSeconds.value,
                        playbackDurationSeconds = playbackManager.durationSeconds.value,
                        currentExperienceId = playbackManager.currentExperienceId.value,
                        subtitleTracks = playbackManager.reportableSubtitleTracks(),
                        bootId = playbackManager.bootId,
                        telemetrySeq = playbackManager.nextTelemetrySeq(),
                        deviceMonotonicMs = playbackManager.positionMs.value,
                        playbackPositionMs = playbackManager.positionMs.value,
                        playbackDurationMs = playbackManager.durationMs.value,
                    )
                )

                response.pendingCommands.forEach { commandExecutor.execute(it) }
                if (response.realtimeEnabled && realtimeManager.connectionState.value != com.poetics.player.realtime.ConnectionState.CONNECTED) {
                    try {
                        realtimeManager.connect()
                    } catch (_: Exception) {
                    }
                }

                delay(
                    if (playbackManager.playbackState.value.wireValue == "playing") {
                        Constants.HEARTBEAT_PLAYBACK_MS
                    } else if (response.realtimeEnabled) {
                        Constants.HEARTBEAT_RELAXED_MS
                    } else {
                        Constants.HEARTBEAT_INTERVAL_MS
                    }
                )
            }
        }

        return Service.START_STICKY
    }

    override fun onDestroy() {
        loopJob?.cancel()
        lifecycleScope.launch { realtimeManager.disconnect() }
        super.onDestroy()
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(CHANNEL_ID, "Poetics Heartbeat", NotificationManager.IMPORTANCE_LOW)
            val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(channel)
        }
    }

    private fun buildNotification(): Notification {
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setContentTitle("Poetics headset service")
            .setContentText("Maintaining heartbeat and Realtime session")
            .setSmallIcon(R.drawable.ic_dialog_info)
            .build()
    }

    companion object {
        private const val CHANNEL_ID = "poetics_heartbeat"
        private const val NOTIFICATION_ID = 101

        fun start(context: Context) {
            val intent = Intent(context, HeartbeatService::class.java)
            context.startForegroundService(intent)
        }
    }
}