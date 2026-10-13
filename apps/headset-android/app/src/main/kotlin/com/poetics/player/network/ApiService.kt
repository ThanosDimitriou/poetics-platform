package com.poetics.player.network

import android.util.Log
import com.poetics.player.Constants
import com.poetics.player.network.models.AckRequest
import com.poetics.player.network.models.HeartbeatRequest
import com.poetics.player.network.models.HeartbeatResponse
import com.poetics.player.network.models.PairRequest
import com.poetics.player.network.models.PairResponse
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.defaultRequest
import io.ktor.client.request.header
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpStatusCode
import io.ktor.http.contentType
import io.ktor.serialization.kotlinx.json.json
import kotlinx.serialization.json.Json

/**
 * HTTP service for the three Supabase Edge Function endpoints:
 *   - POST /functions/v1/pair-device
 *   - POST /functions/v1/device-heartbeat
 *   - POST /functions/v1/device-ack-command
 *
 * Header contract (§0.1):
 *   apikey: SUPABASE_ANON_KEY               (every request)
 *   Authorization: Bearer <device_token>     (heartbeat + ack)
 *   Authorization: Bearer <SUPABASE_ANON_KEY>(pair-device only)
 */
class ApiService {

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        isLenient = true
    }

    private val httpClient = HttpClient(CIO) {
        install(ContentNegotiation) {
            json(json)
        }
        defaultRequest {
            header("apikey", Constants.SUPABASE_ANON_KEY)
            contentType(ContentType.Application.Json)
        }
    }

    // ── Pairing ─────────────────────────────────────────────

    /**
     * Exchange an 8-character hexadecimal pair code for a long-lived device token.
     * Auth: Bearer <SUPABASE_ANON_KEY> (not the device_token).
     *
     * @throws PairException on 400 (invalid code) or 410 (expired code)
     */
    suspend fun pairDevice(request: PairRequest): PairResponse {
        Log.i(TAG, "pairDevice() url=${Constants.PAIR_URL}")
        val response: HttpResponse = httpClient.post(Constants.PAIR_URL) {
            header("Authorization", "Bearer ${Constants.SUPABASE_ANON_KEY}")
            setBody(request)
        }
        Log.i(TAG, "pairDevice() status=${response.status}")
        return when (response.status) {
            HttpStatusCode.OK -> response.body()
            HttpStatusCode.BadRequest -> throw PairException(
                code = 400,
                message = "Invalid or already-used pair code"
            )
            HttpStatusCode.NotFound -> {
                val body = response.bodyAsText()
                Log.w(TAG, "Pair returned 404: $body")
                throw PairException(
                    code = 404,
                    message = "Pair code not found — check the code and try again"
                )
            }
            HttpStatusCode.Gone -> throw PairException(
                code = 410,
                message = "Pair code expired — generate a new code on the dashboard"
            )
            else -> {
                val body = response.bodyAsText()
                Log.w(TAG, "Pair returned ${response.status}: $body")
                throw PairException(
                    code = response.status.value,
                    message = "Unexpected response (${response.status.value}): $body"
                )
            }
        }
    }

    // ── Heartbeat ───────────────────────────────────────────

    /**
     * Send telemetry every 5s while awake; returns any pending commands + kiosk config.
     * Auth: Bearer <device_token>.
     *
     * @return HeartbeatResponse on success
     * @throws AuthException on 401 (token revoked — caller must wipe + re-pair)
     */
    suspend fun sendHeartbeat(
        deviceToken: String,
        request: HeartbeatRequest,
    ): HeartbeatResponse {
        val response: HttpResponse = httpClient.post(Constants.HEARTBEAT_URL) {
            header("Authorization", "Bearer $deviceToken")
            setBody(request)
        }
        return when (response.status) {
            HttpStatusCode.OK -> response.body()
            HttpStatusCode.Unauthorized -> throw AuthException("Device token rejected (401)")
            else -> {
                Log.w(TAG, "Heartbeat returned ${response.status}: ${response.bodyAsText()}")
                throw NetworkException("Heartbeat failed: ${response.status}")
            }
        }
    }

    // ── Command Ack ─────────────────────────────────────────

    /**
     * Acknowledge a command as executed ("ack") or failed ("failed" + error message).
     * Auth: Bearer <device_token>.
     */
    suspend fun ackCommand(
        deviceToken: String,
        request: AckRequest,
    ) {
        val response: HttpResponse = httpClient.post(Constants.ACK_URL) {
            header("Authorization", "Bearer $deviceToken")
            setBody(request)
        }
        when (response.status) {
            HttpStatusCode.OK -> { /* success */ }
            HttpStatusCode.Unauthorized -> throw AuthException("Device token rejected (401)")
            else -> Log.w(TAG, "Ack returned ${response.status}: ${response.bodyAsText()}")
        }
    }

    fun close() {
        httpClient.close()
    }

    companion object {
        private const val TAG = "ApiService"
    }
}

// ── Exceptions ──────────────────────────────────────────────

/** 401 — device token revoked. Caller must wipe token and show pairing screen. */
class AuthException(message: String) : Exception(message)

/** 400/410 from pair-device. */
class PairException(val code: Int, message: String) : Exception(message)

/** Generic network / 5xx error. */
class NetworkException(message: String) : Exception(message)
