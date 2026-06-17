package com.poetics.player.ui

import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.lifecycleScope
import com.poetics.player.command.CommandExecutor
import com.poetics.player.data.SecureStorage
import com.poetics.player.network.ApiService
import com.poetics.player.network.models.PairRequest
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.realtime.RealtimeManager
import com.poetics.player.service.HeartbeatService
import kotlinx.coroutines.launch

class MainActivity : ComponentActivity() {
    private lateinit var secureStorage: SecureStorage
    private lateinit var apiService: ApiService
    private lateinit var playbackManager: PlaybackManager
    private lateinit var commandExecutor: CommandExecutor
    private lateinit var realtimeManager: RealtimeManager

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        secureStorage = SecureStorage(this)
        apiService = ApiService()
        playbackManager = PlaybackManager(this)
        commandExecutor = CommandExecutor(playbackManager, apiService, secureStorage)
        realtimeManager = RealtimeManager(secureStorage, playbackManager, commandExecutor)

        setContent {
            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    var pairCode by remember { mutableStateOf("") }
                    var status by remember { mutableStateOf("Unpaired") }

                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                    ) {
                        Text("Poetics headset scaffold", style = MaterialTheme.typography.headlineMedium)
                        Text(
                            "Pairing, heartbeat, command ack, Realtime session restore, and command broadcast are scaffolded here. Advanced kiosk and immersive behavior still need to be ported.",
                            style = MaterialTheme.typography.bodyMedium,
                        )
                        OutlinedTextField(
                            value = pairCode,
                            onValueChange = { pairCode = it.take(6) },
                            label = { Text("Pair code") },
                            modifier = Modifier.fillMaxWidth(),
                        )
                        Button(
                            onClick = {
                                lifecycleScope.launch {
                                    status = "Pairing..."
                                    runCatching {
                                        val response = apiService.pairDevice(
                                            PairRequest(
                                                pairCode = pairCode,
                                                serial = Build.SERIAL ?: Build.MODEL,
                                                model = Build.MODEL,
                                                firmwareVersion = Build.VERSION.RELEASE,
                                            )
                                        )
                                        secureStorage.savePairing(response)
                                        realtimeManager.connect()
                                        HeartbeatService.start(this@MainActivity)
                                    }.onSuccess {
                                        status = "Paired and service started"
                                    }.onFailure {
                                        status = it.message ?: "Pairing failed"
                                    }
                                }
                            },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Pair device")
                        }
                        Button(
                            onClick = { HeartbeatService.start(this@MainActivity) },
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text("Start heartbeat")
                        }
                        Text(status, style = MaterialTheme.typography.bodyLarge)
                    }
                }
            }
        }
    }
}