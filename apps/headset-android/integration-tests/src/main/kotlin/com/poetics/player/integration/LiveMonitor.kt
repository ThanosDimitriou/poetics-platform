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
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.io.File
import java.time.Instant
import java.time.LocalDateTime
import java.time.format.DateTimeFormatter
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.math.min

/**
 * Resilient live monitor that connects as a simulated device to the Supabase
 * Realtime channel and prints every incoming event in real-time.
 *
 * **Resilience features:**
 * - Auto-reconnect with exponential backoff on any disconnection or error
 * - Periodic heartbeat that refreshes the RT session before tokens expire
 * - Supervisor scope so one failing listener doesn't kill the others
 * - Graceful shutdown hook on Ctrl+C / SIGTERM
 *
 * Run with: ./gradlew :integration-tests:run
 */
fun main() = runBlocking {
    val timestamp = DateTimeFormatter.ofPattern("HH:mm:ss.SSS")

    fun log(tag: String, message: String) {
        val now = LocalDateTime.now().format(timestamp)
        println("[$now] [$tag] $message")
    }

    log("INIT", "═══════════════════════════════════════════════════")
    log("INIT", "  Poetics VR — Live Realtime Monitor (resilient)")
    log("INIT", "═══════════════════════════════════════════════════")

    // ── Load config ──────────────────────────────────────────
    val config = IntegrationConfig
    if (!config.hasRequiredCredentials()) {
        log("ERROR", "Missing credentials in .env file. Please configure SUPABASE_ANON_KEY, POETICS_OPERATOR_EMAIL, POETICS_OPERATOR_PASSWORD.")
        return@runBlocking
    }

    val jsonParser = Json { ignoreUnknownKeys = true; encodeDefaults = true }

    val httpClient = HttpClient(CIO) {
        install(ContentNegotiation) { json(jsonParser) }
    }

    // ── Load or create device session ────────────────────────
    val sessionFile = File(
        File(System.getProperty("user.dir") ?: ".").let {
            if (it.name == "integration-tests") it.parentFile else it
        },
        ".test-session.json"
    )

    var pairResponse: PairResponse? = null

    if (sessionFile.exists()) {
        try {
            pairResponse = jsonParser.decodeFromString<PairResponse>(sessionFile.readText())
            log("SESSION", "Loaded cached session for device: ${pairResponse!!.deviceId}")
        } catch (e: Exception) {
            log("SESSION", "Failed to load cached session: ${e.message}")
        }
    }

    if (pairResponse == null) {
        val code = config.pairCode
        if (code == null) {
            log("ERROR", "No cached session and no POETICS_TEST_PAIR_CODE in .env. Cannot connect.")
            return@runBlocking
        }
        log("PAIR", "Pairing with code: $code ...")
        val request = PairRequest(
            pairCode = code,
            serial = "LIVE-MONITOR-SERIAL",
            model = "Live Monitor (Mac)",
            firmwareVersion = "1.0.0"
        )
        pairResponse = httpClient.post("${config.supabaseUrl}/functions/v1/pair-device") {
            header("apikey", config.supabaseAnonKey)
            contentType(ContentType.Application.Json)
            setBody(request)
        }.body<PairResponse>()

        if (pairResponse!!.realtime == null) {
            log("ERROR", "pair-device did not return realtime session block. Cannot connect.")
            return@runBlocking
        }
        sessionFile.writeText(jsonParser.encodeToString(pairResponse!!))
        log("PAIR", "Paired successfully! Device ID: ${pairResponse!!.deviceId}")
    }

    val session = pairResponse!!

    class SimulatedPlaybackState(
        var state: String = "idle",
        var currentExperienceId: String? = null,
        var durationSeconds: Int = 120, // default 2 minutes (120s)
        var positionSeconds: Int = 0,
        var startTimeMillis: Long = 0L
    )
    val playbackState = SimulatedPlaybackState()

    fun updatePlaybackState() {
        if (playbackState.state == "playing") {
            val elapsed = (System.currentTimeMillis() - playbackState.startTimeMillis) / 1000
            if (elapsed >= playbackState.durationSeconds) {
                playbackState.state = "finished"
                playbackState.positionSeconds = playbackState.durationSeconds
            } else {
                playbackState.positionSeconds = elapsed.toInt()
            }
        } else if (playbackState.state == "finished") {
            playbackState.state = "idle"
            playbackState.positionSeconds = 0
        }
    }

    suspend fun sendAck(commandId: String, status: String, error: String? = null) {
        try {
            httpClient.post("${config.supabaseUrl}/functions/v1/device-ack-command") {
                header("apikey", config.supabaseAnonKey)
                header("Authorization", "Bearer ${session.deviceToken}")
                contentType(ContentType.Application.Json)
                setBody(AckRequest(commandId, status, error))
            }
            log("ACK", "Sent ack for command $commandId: status=$status")
        } catch (e: Exception) {
            log("⚠️  ACK-ERR", "Failed to send ack: ${e.message}")
        }
    }

    // ── Heartbeat helper (refreshes RT tokens) ───────────────
    suspend fun sendHeartbeat(): HeartbeatResponse {
        updatePlaybackState()
        val isPlaybackActive = playbackState.state == "playing" || playbackState.state == "finished"
        return httpClient.post("${config.supabaseUrl}/functions/v1/device-heartbeat") {
            header("apikey", config.supabaseAnonKey)
            header("Authorization", "Bearer ${session.deviceToken}")
            contentType(ContentType.Application.Json)
            setBody(HeartbeatRequest(
                batteryPercent = 100,
                isCharging = true,
                playbackState = playbackState.state,
                playbackPositionSeconds = if (isPlaybackActive) playbackState.positionSeconds else null,
                playbackDurationSeconds = if (isPlaybackActive) playbackState.durationSeconds else null,
                currentExperienceId = if (isPlaybackActive) playbackState.currentExperienceId else null
            ))
        }.body<HeartbeatResponse>()
    }

    // ── Graceful shutdown ────────────────────────────────────
    val shutdownRequested = AtomicBoolean(false)
    Runtime.getRuntime().addShutdownHook(Thread {
        shutdownRequested.set(true)
        println()
        runBlocking {
            log("SHUTDOWN", "Cleaning up...")
        }
    })

    // ── Reconnect loop ───────────────────────────────────────
    var attempt = 0
    val maxBackoffMs = 30_000L
    val heartbeatIntervalMs = 15_000L // every 15s, matching the app

    while (isActive && !shutdownRequested.get()) {
        var deviceClient: SupabaseClient? = null

        try {
            if (attempt > 0) {
                val backoffMs = min(1_000L * (1L shl min(attempt, 5)), maxBackoffMs)
                log("RECONNECT", "Attempt #$attempt — waiting ${backoffMs / 1000}s before reconnecting...")
                delay(backoffMs)
            }

            val rtSession = session.realtime!!

            // ── Create fresh Supabase client ─────────────────
            deviceClient = createSupabaseClient(
                supabaseUrl = config.supabaseUrl,
                supabaseKey = config.supabaseAnonKey
            ) {
                install(io.github.jan.supabase.auth.Auth) {
                    autoLoadFromStorage = false
                    autoSaveToStorage = false
                }
                install(Realtime)
            }

            val remainingExpiresIn = rtSession.expiresAt - (System.currentTimeMillis() / 1000)
            if (remainingExpiresIn <= 0) {
                log("SESSION", "Token is expired. Refreshing session using refresh token...")
                try {
                    val freshSession = deviceClient.auth.refreshSession(rtSession.refreshToken)
                    val updatedRealtime = rtSession.copy(
                        accessToken = freshSession.accessToken,
                        refreshToken = freshSession.refreshToken,
                        expiresAt = (System.currentTimeMillis() / 1000) + freshSession.expiresIn,
                        expiresIn = freshSession.expiresIn
                    )
                    val updatedResponse = pairResponse?.copy(realtime = updatedRealtime) ?: session.copy(realtime = updatedRealtime)
                    pairResponse = updatedResponse
                    sessionFile.writeText(jsonParser.encodeToString(updatedResponse))
                    log("SESSION", "Token refreshed and saved successfully.")
                } catch (e: Exception) {
                    log("❌ REFRESH-ERR", "Failed to refresh session: ${e.message}")
                    throw e
                }
            } else {
                deviceClient.auth.importSession(
                    UserSession(
                        accessToken = rtSession.accessToken,
                        refreshToken = rtSession.refreshToken,
                        expiresIn = remainingExpiresIn,
                        tokenType = "Bearer",
                        user = null
                    )
                )
            }

            val deviceChannel = deviceClient.realtime.channel(rtSession.topic) {
                isPrivate = true
                presence {
                    key = session.deviceId
                }
            }

            // ── Use supervisor scope so individual listener failures
            //    don't tear down the whole connection ─────────
            coroutineScope {
                val supervisorJob = SupervisorJob(coroutineContext[kotlinx.coroutines.Job])

                // Helper to update state and immediately track presence
                suspend fun trackPresenceImmediate() {
                    updatePlaybackState()
                    try {
                        val presenceState = buildJsonObject {
                            put("device_id", session.deviceId)
                            session.podId?.let { put("pod_id", it) }
                            put("playback_state", playbackState.state)
                            put("battery_percent", 100)
                            put("updated_at", Instant.now().toString())
                        }
                        deviceChannel.track(presenceState)
                        log("SIMULATOR", "Tracked presence: state=${playbackState.state}")
                    } catch (e: Exception) {
                        log("⚠️  PRES-ERR", "Failed to track presence: ${e.message}")
                    }
                }

                fun handleLaunch(experienceId: String?, duration: Int) {
                    playbackState.state = "playing"
                    playbackState.currentExperienceId = experienceId
                    playbackState.durationSeconds = if (duration > 0) duration else 120
                    playbackState.positionSeconds = 0
                    playbackState.startTimeMillis = System.currentTimeMillis()
                    log("SIMULATOR", "Started simulated video playback: experienceId=$experienceId, duration=${playbackState.durationSeconds}s")
                }

                fun handleStop() {
                    playbackState.state = "idle"
                    playbackState.currentExperienceId = null
                    playbackState.positionSeconds = 0
                    log("SIMULATOR", "Stopped simulated video playback (idle)")
                }

                // Listen for commands (dashboard → device)
                val cmdJob = deviceChannel.broadcastFlow<BroadcastCommand>(event = "command")
                    .onEach { cmd ->
                        if (cmd.deviceId == session.deviceId) {
                            log("⚡ COMMAND", "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")
                            log("⚡ COMMAND", "Command: ${cmd.command}")
                            log("⚡ COMMAND", "ID:      ${cmd.id}")
                            log("⚡ COMMAND", "Payload: ${cmd.payload}")
                            log("⚡ COMMAND", "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━")

                            when (cmd.command) {
                                "launch" -> {
                                    val expId = cmd.payload?.get("experience_id")?.toString()?.replace("\"", "")
                                    val duration = cmd.payload?.get("duration_seconds")?.toString()?.toIntOrNull() ?: 120
                                    handleLaunch(expId, duration)
                                    sendAck(cmd.id, "ack")
                                    trackPresenceImmediate()
                                }
                                "stop" -> {
                                    handleStop()
                                    sendAck(cmd.id, "ack")
                                    trackPresenceImmediate()
                                }
                                else -> {
                                    sendAck(cmd.id, "ack")
                                }
                            }
                        } else {
                            log("  COMMAND", "(for other device ${cmd.deviceId}): ${cmd.command}")
                        }
                    }
                    .catch { e -> log("⚠️  CMD-ERR", "Command listener error: ${e.message}") }
                    .launchIn(this)

                // Listen for telemetry (any device broadcasts)
                val telJob = deviceChannel.broadcastFlow<TelemetryPayload>(event = "telemetry")
                    .onEach { tel ->
                        log("📡 TELEMETRY", "device=${tel.deviceId} state=${tel.playbackState} pos=${tel.playbackPositionSeconds}s/${tel.playbackDurationSeconds}s battery=${tel.batteryPercent}%")
                    }
                    .catch { e -> log("⚠️  TEL-ERR", "Telemetry listener error: ${e.message}") }
                    .launchIn(this)

                // Listen for presence changes
                val presJob = deviceChannel.presenceChangeFlow()
                    .onEach { action ->
                        for (join in action.joins) {
                            log("🟢 JOINED", "Key: ${join.key} → ${join.value.state}")
                        }
                        for (leave in action.leaves) {
                            log("🔴 LEFT", "Key: ${leave.key}")
                        }
                    }
                    .catch { e -> log("⚠️  PRES-ERR", "Presence listener error: ${e.message}") }
                    .launchIn(this)

                // Subscribe & track presence
                deviceChannel.subscribe(blockUntilSubscribed = true)
                trackPresenceImmediate()

                // Telemetry broadcast loop (runs every 1s while playing)
                val telBroadcastJob = launch(supervisorJob) {
                    while (isActive && !shutdownRequested.get()) {
                        updatePlaybackState()
                        if (playbackState.state == "playing") {
                            try {
                                val telemetryPayload = buildJsonObject {
                                    put("device_id", session.deviceId)
                                    put("playback_state", playbackState.state)
                                    put("playback_position_seconds", playbackState.positionSeconds)
                                    put("playback_duration_seconds", playbackState.durationSeconds)
                                    put("current_experience_id", playbackState.currentExperienceId ?: "")
                                    put("battery_percent", 100)
                                    put("is_charging", true)
                                    put("heartbeat_at", Instant.now().toString())
                                }
                                deviceChannel.broadcast(event = "telemetry", telemetryPayload)
                            } catch (e: Exception) {
                                log("⚠️  TEL-ERR", "Failed to broadcast telemetry: ${e.message}")
                            }
                        }
                        delay(1000L)
                    }
                }

                // ── Connected! ───────────────────────────────
                attempt = 0  // reset backoff on successful connection
                log("CONNECTED", "═══════════════════════════════════════════════════")
                log("CONNECTED", "  Joined channel: ${rtSession.topic}")
                log("CONNECTED", "  Device ID:      ${session.deviceId}")
                log("CONNECTED", "  Org ID:         ${session.organizationId}")
                log("CONNECTED", "═══════════════════════════════════════════════════")
                log("CONNECTED", "  Listening for commands, telemetry, and presence...")
                log("CONNECTED", "  Press Ctrl+C to stop.")
                log("CONNECTED", "═══════════════════════════════════════════════════")

                // ── Heartbeat + keep-alive loop ──────────────
                val heartbeatJob = launch(supervisorJob) {
                    while (isActive && !shutdownRequested.get()) {
                        delay(heartbeatIntervalMs)
                        try {
                            val hbResponse = sendHeartbeat()
                            log("💓 HEARTBEAT", "ok=${hbResponse.ok} pending_cmds=${hbResponse.pendingCommands.size} rt_enabled=${hbResponse.realtimeEnabled}")

                            // Process pending commands
                            for (cmd in hbResponse.pendingCommands) {
                                log("💓 CMD", "Pending Command: ${cmd.command} (ID: ${cmd.id})")
                                when (cmd.command) {
                                    "launch" -> {
                                        val expId = cmd.payload?.get("experience_id")?.toString()?.replace("\"", "")
                                        val duration = cmd.payload?.get("duration_seconds")?.toString()?.toIntOrNull() ?: 120
                                        handleLaunch(expId, duration)
                                        sendAck(cmd.id, "ack")
                                        trackPresenceImmediate()
                                    }
                                    "stop" -> {
                                        handleStop()
                                        sendAck(cmd.id, "ack")
                                        trackPresenceImmediate()
                                    }
                                    else -> {
                                        sendAck(cmd.id, "ack")
                                    }
                                }
                            }

                            // Re-track presence to keep it fresh
                            trackPresenceImmediate()
                        } catch (e: CancellationException) {
                            throw e
                        } catch (e: Exception) {
                            log("⚠️  HB-ERR", "Heartbeat failed: ${e.message}")
                        }
                    }
                }
                // Listen for manual stdin triggers to play/stop simulated videos
                val stdinJob = launch(kotlinx.coroutines.Dispatchers.IO) {
                    val reader = java.io.BufferedReader(java.io.InputStreamReader(System.`in`))
                    while (isActive && !shutdownRequested.get()) {
                        try {
                            val line = reader.readLine()?.trim()?.lowercase() ?: break
                            if (line == "play" || line == "launch") {
                                handleLaunch("simulated-experience-id", 120)
                                trackPresenceImmediate()
                            } else if (line == "stop") {
                                handleStop()
                                trackPresenceImmediate()
                            }
                        } catch (_: Exception) {}
                    }
                }

                // Block until something kills us (error, shutdown, or cancel)
                try {
                    heartbeatJob.join()
                } finally {
                    // Clean up this connection attempt
                    heartbeatJob.cancel()
                    telBroadcastJob.cancel()
                    stdinJob.cancel()
                    cmdJob.cancel()
                    telJob.cancel()
                    presJob.cancel()
                    supervisorJob.cancel()
                    try {
                        deviceChannel.unsubscribe()
                    } catch (_: Exception) {}
                }
            }

        } catch (e: CancellationException) {
            throw e  // let normal cancellation propagate
        } catch (e: Exception) {
            log("❌ ERROR", "Connection lost: ${e.message}")
            attempt++
        } finally {
            try {
                deviceClient?.close()
            } catch (_: Exception) {}
        }
    }

    httpClient.close()
    log("SHUTDOWN", "Monitor stopped.")
}
