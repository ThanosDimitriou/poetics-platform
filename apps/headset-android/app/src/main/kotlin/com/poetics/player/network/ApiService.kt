package com.poetics.player.network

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

    suspend fun pairDevice(request: PairRequest): PairResponse {
        val response: HttpResponse = httpClient.post(Constants.PAIR_URL) {
            header("Authorization", "Bearer ${Constants.SUPABASE_ANON_KEY}")
            setBody(request)
        }
        return when (response.status) {
            HttpStatusCode.OK -> response.body()
            else -> throw IllegalStateException("Pairing failed: ${response.status} ${response.bodyAsText()}")
        }
    }

    suspend fun sendHeartbeat(deviceToken: String, request: HeartbeatRequest): HeartbeatResponse {
        val response: HttpResponse = httpClient.post(Constants.HEARTBEAT_URL) {
            header("Authorization", "Bearer $deviceToken")
            setBody(request)
        }
        return when (response.status) {
            HttpStatusCode.OK -> response.body()
            HttpStatusCode.Unauthorized -> throw IllegalStateException("Device token rejected")
            else -> throw IllegalStateException("Heartbeat failed: ${response.status} ${response.bodyAsText()}")
        }
    }

    suspend fun ackCommand(deviceToken: String, request: AckRequest) {
        val response: HttpResponse = httpClient.post(Constants.ACK_URL) {
            header("Authorization", "Bearer $deviceToken")
            setBody(request)
        }
        if (response.status != HttpStatusCode.OK && response.status != HttpStatusCode.Unauthorized) {
            throw IllegalStateException("Ack failed: ${response.status} ${response.bodyAsText()}")
        }
    }
}