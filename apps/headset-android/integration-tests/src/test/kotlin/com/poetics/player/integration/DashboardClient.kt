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
import io.ktor.client.HttpClient
import io.ktor.client.engine.cio.CIO
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.get
import io.ktor.client.statement.bodyAsText
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.time.Instant

class DashboardClient(
    private val scope: CoroutineScope
) {
    private val httpClient = HttpClient(CIO)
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
        ch.broadcast("command_hint", jsonPayload)
        println("Dashboard broadcasted command '$command' to device ID: $deviceId")
    }

    /** Insert through the local backend's user-authorized RLS path before broadcasting a hint. */
    suspend fun enqueueCommand(organizationId: String, commandId: String, deviceId: String, command: String, payload: JsonObject? = null) {
        val session = requireNotNull(supabase.auth.currentSessionOrNull())
        val response = httpClient.post("${IntegrationConfig.supabaseUrl}/rest/v1/pod_device_commands") {
            header("apikey", IntegrationConfig.supabaseAnonKey)
            header("Authorization", "Bearer ${session.accessToken}")
            contentType(ContentType.Application.Json)
            setBody(buildJsonObject {
                put("id", commandId)
                put("organization_id", organizationId)
                put("device_id", deviceId)
                put("command", command)
                put("payload", payload ?: buildJsonObject {})
                put("status", "queued")
                put("requested_by", requireNotNull(session.user).id)
                put("expires_at", Instant.now().plusSeconds(45).toString())
            }.toString())
        }
        check(response.status.value in 200..299) { "Durable command insert rejected: ${response.status}" }
        sendCommand(commandId, deviceId, command, payload)
    }

    suspend fun awaitDurableTelemetry(deviceId: String, position: Int): TelemetryPayload = withTimeout(10_000) {
        val session = requireNotNull(supabase.auth.currentSessionOrNull())
        val parser = Json { ignoreUnknownKeys = true }
        var matching: TelemetryPayload? = null
        while (matching == null) {
            val response = httpClient.get("${IntegrationConfig.supabaseUrl}/rest/v1/pod_device_telemetry?device_id=eq.$deviceId&select=*") {
                header("apikey", IntegrationConfig.supabaseAnonKey)
                header("Authorization", "Bearer ${session.accessToken}")
            }
            check(response.status.value == 200) { "Telemetry read rejected: ${response.status}" }
            matching = parser.decodeFromString<List<TelemetryPayload>>(response.bodyAsText())
                .firstOrNull { it.playbackPositionSeconds == position }
            if (matching == null) delay(100)
        }
        matching
    }

    suspend fun leave() {
        telemetryJob?.cancel()
        presenceJob?.cancel()
        channel?.unsubscribe()
        channel = null
    }

    suspend fun close() {
        httpClient.close()
        supabase.close()
    }
}
