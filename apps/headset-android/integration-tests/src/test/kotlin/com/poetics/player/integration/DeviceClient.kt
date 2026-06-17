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
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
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

    private val _commandsReceived = MutableSharedFlow<BroadcastCommand>(extraBufferCapacity = 50)
    val commandsReceived: SharedFlow<BroadcastCommand> = _commandsReceived.asSharedFlow()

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

    /**
     * Returns true if the cached access token has expired (or will within 60 seconds).
     */
    fun isSessionExpired(): Boolean {
        val rtSession = pairResponse?.realtime ?: return true
        val nowEpochSec = System.currentTimeMillis() / 1000
        return nowEpochSec >= (rtSession.expiresAt - 60)
    }

    /**
     * Refreshes the Supabase session using the cached refresh token.
     * Updates [pairResponse] and persists the new tokens to disk.
     *
     * @throws Exception if the refresh token itself is expired or revoked.
     */
    suspend fun refreshSession() {
        val session = pairResponse ?: throw IllegalStateException("No session to refresh.")
        val rtSession = session.realtime ?: throw IllegalStateException("No realtime block in session.")

        println("Refreshing expired access token using refresh token...")
        val freshSession = supabase.auth.refreshSession(rtSession.refreshToken)
        val updatedRealtime = rtSession.copy(
            accessToken = freshSession.accessToken,
            refreshToken = freshSession.refreshToken,
            expiresAt = (System.currentTimeMillis() / 1000) + freshSession.expiresIn,
            expiresIn = freshSession.expiresIn
        )
        val updatedResponse = session.copy(realtime = updatedRealtime)
        this.pairResponse = updatedResponse
        saveSession(updatedResponse)
        println("Token refreshed successfully. New expiry: ${updatedRealtime.expiresAt}")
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

        // Command stream
        commandJob = ch.broadcastFlow<BroadcastCommand>(event = "command")
            .filter { it.deviceId == session.deviceId }
            .onEach { cmd ->
                println("Device received realtime command: ${cmd.command} (id=${cmd.id})")
                _commandsReceived.tryEmit(cmd)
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

    suspend fun broadcastTelemetry(
        playbackState: String,
        position: Int? = null,
        duration: Int? = null,
        experienceId: String? = null,
        batteryPercent: Int = 100,
        isCharging: Boolean = false,
        temp: Float? = null
    ) {
        val ch = channel ?: throw IllegalStateException("Channel not joined.")
        val session = pairResponse ?: throw IllegalStateException("Not paired.")

        val payload = buildJsonObject {
            put("device_id", session.deviceId)
            put("playback_state", playbackState)
            if (position != null) put("playback_position_seconds", position)
            if (duration != null) put("playback_duration_seconds", duration)
            if (experienceId != null) put("current_experience_id", experienceId)
            put("battery_percent", batteryPercent)
            put("is_charging", isCharging)
            if (temp != null) put("temperature_celsius", temp)
            put("heartbeat_at", java.time.Instant.now().toString())
        }

        ch.broadcast("telemetry", payload)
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
