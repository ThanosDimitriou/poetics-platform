package com.poetics.player.realtime

import com.poetics.player.network.SupabaseProvider
import com.poetics.player.network.models.BroadcastCommand
import io.github.jan.supabase.auth.user.UserSession
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.broadcastFlow
import io.github.jan.supabase.realtime.channel
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.serialization.json.JsonObject

interface RealtimeChannelProvider {
    fun channel(topic: String, presenceKey: String): ChannelHandle
    suspend fun importSession(accessToken: String, refreshToken: String, expiresAt: Long): String
    suspend fun setRealtimeAuth(accessToken: String)
}

interface ChannelHandle {
    suspend fun subscribe()
    suspend fun unsubscribe()
    suspend fun track(state: JsonObject)
    suspend fun broadcast(event: String, payload: JsonObject)
    fun commandFlow(deviceId: String): Flow<BroadcastCommand>
}

class SupabaseChannelProvider : RealtimeChannelProvider {
    override fun channel(topic: String, presenceKey: String): ChannelHandle {
        val channel = SupabaseProvider.client.channel(topic) {
            isPrivate = true
            presence {
                key = presenceKey
            }
        }
        return SupabaseChannelHandle(channel)
    }

    override suspend fun importSession(accessToken: String, refreshToken: String, expiresAt: Long): String {
        val nowSeconds = System.currentTimeMillis() / 1000L
        val expiresIn = (expiresAt - nowSeconds).coerceAtLeast(0L)
        return if (expiresIn > 300L) {
            SupabaseProvider.auth.importSession(
                UserSession(
                    accessToken = accessToken,
                    refreshToken = refreshToken,
                    expiresIn = expiresIn,
                    tokenType = "Bearer",
                    user = null,
                )
            )
            SupabaseProvider.auth.currentAccessTokenOrNull() ?: accessToken
        } else {
            SupabaseProvider.auth.refreshSession(refreshToken).accessToken
        }
    }

    override suspend fun setRealtimeAuth(accessToken: String) {
        SupabaseProvider.realtime.setAuth(accessToken)
    }
}

private class SupabaseChannelHandle(private val channel: RealtimeChannel) : ChannelHandle {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var presenceSubscription: Job? = null

    override suspend fun subscribe() {
        if (presenceSubscription?.isActive != true) {
            presenceSubscription = channel.presenceChangeFlow().onEach { }.launchIn(scope)
        }
        channel.subscribe(blockUntilSubscribed = true)
    }

    override suspend fun unsubscribe() {
        presenceSubscription?.cancel()
        presenceSubscription = null
        channel.unsubscribe()
    }

    override suspend fun track(state: JsonObject) {
        channel.track(state)
    }

    override suspend fun broadcast(event: String, payload: JsonObject) {
        channel.broadcast(event, payload)
    }

    override fun commandFlow(deviceId: String): Flow<BroadcastCommand> {
        return channel.broadcastFlow<BroadcastCommand>(event = "command")
            .filter { it.deviceId == deviceId }
    }
}