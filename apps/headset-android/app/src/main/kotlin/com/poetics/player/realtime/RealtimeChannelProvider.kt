package com.poetics.player.realtime

import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.user.UserSession
import io.github.jan.supabase.realtime.RealtimeChannel
import io.github.jan.supabase.realtime.broadcastFlow
import io.github.jan.supabase.realtime.channel
import com.poetics.player.network.SupabaseProvider
import com.poetics.player.network.models.BroadcastCommand
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.filter
import kotlinx.coroutines.flow.launchIn
import kotlinx.coroutines.flow.onEach
import kotlinx.serialization.json.JsonObject
import android.util.Log

private const val TAG = "SupabaseChannelProvider"

/**
 * Thin abstraction over Supabase Realtime channel operations.
 * Production code uses [SupabaseChannelProvider]; tests use a lightweight fake.
 *
 * This avoids tests needing to mock [RealtimeChannel] directly (which causes
 * OOM due to the heavy Supabase/Ktor type graph).
 */
interface RealtimeChannelProvider {
    fun channel(topic: String, presenceKey: String): ChannelHandle
    suspend fun importSession(accessToken: String, refreshToken: String, expiresAt: Long): RealtimeSessionSnapshot
    suspend fun setRealtimeAuth(accessToken: String)
}

data class RealtimeSessionSnapshot(
    val accessToken: String,
    val refreshToken: String,
    val expiresAt: Long,
)

/**
 * Lightweight handle wrapping a Supabase [RealtimeChannel].
 * Exposes only the operations RealtimeManager actually uses.
 */
interface ChannelHandle {
    suspend fun subscribe()
    suspend fun unsubscribe()
    suspend fun track(state: JsonObject)
    suspend fun broadcast(event: String, payload: JsonObject)
    fun commandFlow(deviceId: String): Flow<BroadcastCommand>
}

// ── Production implementations ──────────────────────────────

/**
 * Default implementation backed by [SupabaseProvider].
 */
class SupabaseChannelProvider : RealtimeChannelProvider {

    override fun channel(topic: String, presenceKey: String): ChannelHandle {
        val ch = SupabaseProvider.client.channel(topic) {
            isPrivate = true
            presence {
                key = presenceKey
            }
        }
        return SupabaseChannelHandle(ch)
    }

    /**
     * Import the device session and ensure the access token is fresh before
     * any WebSocket connection is attempted.
     *
     * Two-path strategy:
     *  A) Token is still valid (TTL >= [REFRESH_THRESHOLD_SEC]):
     *     Call [auth.importSession] normally. The JWT is good, no refresh needed.
     *  B) Token is expired or near-expiry (TTL < [REFRESH_THRESHOLD_SEC]):
     *     Call [auth.refreshSession] directly with our stored [refreshToken].
     *     We do NOT call [auth.importSession] first in this path because the SDK's
     *     [refreshCurrentSession] reads the refresh token from an in-memory session
     *     that was just created with expiresIn=0 — and the SDK discards the refresh
     *     token from that state immediately, causing "No refresh token found in
     *     current session" (IllegalStateException seen in AuthImpl.kt:533).
     */
    override suspend fun importSession(accessToken: String, refreshToken: String, expiresAt: Long): RealtimeSessionSnapshot {
        val nowSec       = System.currentTimeMillis() / 1000L
        val expiresInSec = expiresAt - nowSec   // signed: negative = already expired

        Log.i(TAG, "importSession() — expiresAt=$expiresAt, nowSec=$nowSec, " +
            "expiresInSec=${expiresInSec} " +
            "(${if (expiresInSec <= 0) "EXPIRED ${-expiresInSec}s ago" else "valid, ${expiresInSec}s remaining"})")

        if (expiresInSec >= REFRESH_THRESHOLD_SEC) {
            // ── Path A: token is fresh — import directly ─────────────────────
            Log.i(TAG, "importSession() — Path A: token valid, calling auth.importSession()")
            SupabaseProvider.auth.importSession(
                UserSession(
                    accessToken  = accessToken,
                    refreshToken = refreshToken,
                    expiresIn    = expiresInSec,
                    tokenType    = "Bearer",
                    user         = null,
                )
            )
            Log.i(TAG, "importSession() — Path A: session imported ✓")
            return RealtimeSessionSnapshot(
                accessToken = SupabaseProvider.auth.currentAccessTokenOrNull() ?: accessToken,
                refreshToken = refreshToken,
                expiresAt = expiresAt,
            )
        } else {
            // ── Path B: token expired/near-expiry — refresh directly ──────────
            // We bypass importSession entirely and call refreshSession(refreshToken)
            // directly with our stored refresh token. This avoids the SDK bug where
            // an importSession with expiresIn=0 discards the refresh token from the
            // internal state before refreshCurrentSession() can read it.
            Log.i(TAG, "importSession() — Path B: token expired/near-expiry, " +
                "calling auth.refreshSession(refreshToken) directly")
            val refreshedSession = SupabaseProvider.auth.refreshSession(refreshToken)
            Log.i(TAG, "importSession() — Path B: session refreshed ✓ (new JWT obtained)")
            return RealtimeSessionSnapshot(
                accessToken = refreshedSession.accessToken,
                refreshToken = refreshedSession.refreshToken,
                expiresAt = (System.currentTimeMillis() / 1000L) + refreshedSession.expiresIn,
            )
        }
    }

    override suspend fun setRealtimeAuth(accessToken: String) {
        SupabaseProvider.realtime.setAuth(accessToken)
    }

    companion object {
        private const val TAG = "SupabaseChannelProvider"

        /**
         * Refresh the access token if it has fewer than this many seconds remaining.
         * 5 minutes is a conservative buffer above the 1-hour TTL.
         */
        const val REFRESH_THRESHOLD_SEC = 300L
    }
}

private class SupabaseChannelHandle(private val ch: RealtimeChannel) : ChannelHandle {
    private val presenceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var presenceSubscription: Job? = null

    override suspend fun subscribe() {
        Log.i(TAG, "subscribe() called for ${ch.topic}, ch.status=${ch.status.value}, rt.status=${SupabaseProvider.realtime.status.value}")
        if (presenceSubscription?.isActive != true) {
            // Collecting a presence flow before subscribe forces the SDK to enable
            // presence in the join payload without changing app behavior.
            presenceSubscription = ch.presenceChangeFlow()
                .onEach { }
                .launchIn(presenceScope)
        }
        ch.subscribe(blockUntilSubscribed = true)
        Log.i(TAG, "subscribe() completed for ${ch.topic}, ch.status=${ch.status.value}")
    }

    override suspend fun unsubscribe() {
        presenceSubscription?.cancel()
        presenceSubscription = null
        ch.unsubscribe()
    }

    override suspend fun track(state: JsonObject) {
        ch.track(state)
    }

    override suspend fun broadcast(event: String, payload: JsonObject) {
        ch.broadcast(event = event, payload)
    }

    override fun commandFlow(deviceId: String): Flow<BroadcastCommand> {
        return ch.broadcastFlow<BroadcastCommand>(event = "command")
            .filter { it.deviceId == deviceId }
    }
}
