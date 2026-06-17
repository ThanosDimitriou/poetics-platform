package com.poetics.player.integration

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.realtime.Realtime
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.broadcastFlow
import io.github.jan.supabase.realtime.channel
import io.github.jan.supabase.realtime.presenceDataFlow
import io.github.jan.supabase.realtime.realtime
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject

class DashboardClient(
    private val scope: CoroutineScope
) {
    private val supabase: SupabaseClient = createSupabaseClient(
        supabaseUrl = IntegrationConfig.supabaseUrl,
        supabaseKey = IntegrationConfig.supabaseAnonKey
    ) {
        install(io.github.jan.supabase.auth.Auth) {
            autoLoadFromStorage = false
            autoSaveToStorage = false
        }
        install(Realtime)
    }

    var channel: RealtimeChannel? = null
        private set

    private var telemetryJob: Job? = null
    private var presenceJob: Job? = null

    private val _telemetryReceived = MutableSharedFlow<TelemetryPayload>(extraBufferCapacity = 50)
    val telemetryReceived: SharedFlow<TelemetryPayload> = _telemetryReceived.asSharedFlow()

    private val _presenceReceived = MutableSharedFlow<List<PresenceState>>(extraBufferCapacity = 50)
    val presenceReceived: SharedFlow<List<PresenceState>> = _presenceReceived.asSharedFlow()

    suspend fun login() {
        supabase.auth.signInWith(Email) {
            email = IntegrationConfig.operatorEmail
            password = IntegrationConfig.operatorPassword
        }
        println("Dashboard operator logged in as: ${IntegrationConfig.operatorEmail}")
    }

    suspend fun joinChannel(organizationId: String) {
        val topic = "pods:$organizationId"
        val ch = supabase.realtime.channel(topic) {
            isPrivate = true
        }
        channel = ch

        // Telemetry broadcast stream
        telemetryJob = ch.broadcastFlow<TelemetryPayload>(event = "telemetry")
            .onEach { telemetry ->
                println("Dashboard received telemetry from device: ${telemetry.deviceId} (state=${telemetry.playbackState})")
                _telemetryReceived.tryEmit(telemetry)
            }
            .launchIn(scope)

        // Presence monitoring stream using presenceDataFlow
        presenceJob = ch.presenceDataFlow<PresenceState>()
            .onEach { presenceList ->
                println("Dashboard presence state updated. Active device count: ${presenceList.size}")
                _presenceReceived.tryEmit(presenceList)
            }
            .launchIn(scope)

        ch.subscribe(blockUntilSubscribed = true)
        println("Dashboard joined realtime topic: $topic")
    }

    suspend fun sendCommand(commandId: String, deviceId: String, command: String, payload: JsonObject? = null) {
        val ch = channel ?: throw IllegalStateException("Channel not joined.")
        val broadcastCmd = BroadcastCommand(
            id = commandId,
            deviceId = deviceId,
            command = command,
            payload = payload
        )
        val jsonPayload = Json.encodeToJsonElement(broadcastCmd).jsonObject
        ch.broadcast("command", jsonPayload)
        println("Dashboard broadcasted command '$command' to device ID: $deviceId")
    }

    suspend fun leave() {
        telemetryJob?.cancel()
        presenceJob?.cancel()
        channel?.unsubscribe()
        channel = null
    }

    suspend fun close() {
        supabase.close()
    }
}
