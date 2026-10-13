package com.poetics.player.integration

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.user.UserSession
import io.github.jan.supabase.createSupabaseClient
import io.github.jan.supabase.realtime.Realtime
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.broadcastFlow
import io.github.jan.supabase.realtime.channel
import io.github.jan.supabase.realtime.realtime
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.encodeToJsonElement
import kotlinx.serialization.json.put
import java.io.File

class DeviceClient(
    private val scope: CoroutineScope
) {
    private val sessionFile = File(
        File(System.getProperty("user.dir") ?: ".").let {
            if (it.name == "integration-tests") it.parentFile else it
        },
        ".test-session.json"
    )

    private val jsonParser = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private val httpClient = HttpClient(CIO) {
        install(ContentNegotiation) {
            json(jsonParser)
        }
    }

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

    var pairResponse: PairResponse? = null
        private set

    var channel: RealtimeChannel? = null
        private set

    private var commandJob: Job? = null

    private val _commandsReceived = MutableSharedFlow<Command>(extraBufferCapacity = 50)
    val commandsReceived: SharedFlow<Command> = _commandsReceived.asSharedFlow()
    private val _commandHints = MutableSharedFlow<Unit>(extraBufferCapacity = 1)
    val commandHints: SharedFlow<Unit> = _commandHints.asSharedFlow()

    fun loadCachedSession(): Boolean {
        if (sessionFile.exists()) {
            try {
                val content = sessionFile.readText()
                val response = jsonParser.decodeFromString<PairResponse>(content)
                if (response.realtime != null) {
                    this.pairResponse = response
                    println("Loaded cached pairing session for device ID: ${response.deviceId}")
                    return true
                }
            } catch (e: Exception) {
                println("Failed to load cached session from ${sessionFile.absolutePath}: ${e.message}")
            }
        }
        return false
    }

    fun saveSession(response: PairResponse) {
        try {
            val content = jsonParser.encodeToString(response)
            sessionFile.writeText(content)
            println("Saved pairing session to ${sessionFile.absolutePath}")
        } catch (e: Exception) {
            println("Failed to save session: ${e.message}")
        }
    }

    fun clearCachedSession() {
        if (sessionFile.exists()) {
            sessionFile.delete()
        }
        pairResponse = null
    }

    suspend fun pair(code: String): PairResponse {
        val request = PairRequest(
            pairCode = code,
            serial = "INTEGRATION-TEST-SERIAL-12345",
            model = "Integration Test Simulator",
            firmwareVersion = "1.0.0"
        )
        val response: PairResponse = httpClient.post("${IntegrationConfig.supabaseUrl}/functions/v1/pair-device") {
            header("apikey", IntegrationConfig.supabaseAnonKey)
            contentType(ContentType.Application.Json)
            setBody(request)
        }.body()

        if (response.realtime == null) {
            throw IllegalStateException("Edge function did not return the expected 'realtime' session block. Cannot proceed with Realtime tests.")
        }

        this.pairResponse = response
        saveSession(response)
        return response
    }

    suspend fun heartbeat(request: HeartbeatRequest): HeartbeatResponse {
        val session = pairResponse ?: throw IllegalStateException("Not paired or session not loaded.")
        return httpClient.post("${IntegrationConfig.supabaseUrl}/functions/v1/device-heartbeat") {
            header("apikey", IntegrationConfig.supabaseAnonKey)
            header("Authorization", "Bearer ${session.deviceToken}")
            contentType(ContentType.Application.Json)
            setBody(request)
        }.body()
    }

    suspend fun ackCommand(commandId: String, status: String, error: String? = null): Boolean {
        val session = pairResponse ?: throw IllegalStateException("Not paired or session not loaded.")
        val request = AckRequest(commandId, status, error)
        val response = httpClient.post("${IntegrationConfig.supabaseUrl}/functions/v1/device-ack-command") {
            header("apikey", IntegrationConfig.supabaseAnonKey)
            header("Authorization", "Bearer ${session.deviceToken}")
            contentType(ContentType.Application.Json)
            setBody(request)
        }
        return response.status.value == 200
    }

    suspend fun joinChannel() {
        val session = pairResponse ?: throw IllegalStateException("Not paired or session not loaded.")
        val rtSession = session.realtime ?: throw IllegalStateException("No realtime credentials in session.")

        // Import the token into Auth module
        supabase.auth.importSession(
            UserSession(
                accessToken = rtSession.accessToken,
                refreshToken = rtSession.refreshToken,
                expiresIn = rtSession.expiresIn,
                tokenType = "Bearer",
                user = null
            )
        )

        val ch = supabase.realtime.channel(rtSession.topic) {
            isPrivate = true
            presence {
                key = session.deviceId
            }
        }
        channel = ch

        // Realtime is only a wake-up hint. Commands come from authenticated HTTP.
        commandJob = ch.broadcastFlow<JsonElement>(event = "command_hint")
            .filter { payload ->
                val target = ((payload as? JsonObject)?.get("device_id") as? JsonPrimitive)
                target?.isString == true && target.content == session.deviceId
            }
            .conflate()
            .onEach {
                _commandHints.tryEmit(Unit)
                delay(250)
                val response = heartbeat(HeartbeatRequest(playbackState = "idle"))
                response.pendingCommands.forEach { command -> _commandsReceived.emit(command) }
            }
            .launchIn(scope)

        ch.subscribe(blockUntilSubscribed = true)
        println("Device joined realtime topic: ${rtSession.topic}")
    }

    suspend fun trackPresence(state: String, battery: Int = 100) {
        val ch = channel ?: throw IllegalStateException("Channel not joined.")
        val session = pairResponse ?: throw IllegalStateException("Not paired.")
        val presence = buildJsonObject {
            put("device_id", session.deviceId)
            session.podId?.let { put("pod_id", it) }
            put("playback_state", state)
            put("battery_percent", battery)
            put("updated_at", java.time.Instant.now().toString())
        }
        ch.track(presence)
    }

    suspend fun sendTelemetry(
        playbackState: String,
        position: Int? = null,
        duration: Int? = null,
        experienceId: String? = null,
        batteryPercent: Int = 100,
        isCharging: Boolean = false,
        temp: Float? = null
    ): HeartbeatResponse {
        return heartbeat(HeartbeatRequest(
            playbackState = playbackState,
            playbackPositionSeconds = position,
            playbackDurationSeconds = duration,
            currentExperienceId = experienceId,
            batteryPercent = batteryPercent,
            isCharging = isCharging,
            temperatureCelsius = temp,
        ))
    }

    suspend fun leave() {
        commandJob?.cancel()
        channel?.unsubscribe()
        channel = null
    }

    suspend fun close() {
        httpClient.close()
        supabase.close()
    }
}
