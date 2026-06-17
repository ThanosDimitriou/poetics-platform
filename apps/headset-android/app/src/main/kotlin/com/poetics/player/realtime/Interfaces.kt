package com.poetics.player.realtime

import com.poetics.player.playback.PlaybackState
import kotlinx.coroutines.flow.StateFlow

/**
 * Read-only view of [com.poetics.player.data.SecureStorage] for
 * components that only need to read credentials (e.g. [RealtimeManager]).
 *
 * This interface enables JVM unit testing without pulling in
 * DataStore, Tink, or Android Keystore transitive dependencies.
 */
interface SecureStorageReader {
    suspend fun getDeviceId(): String?
    suspend fun getPodId(): String?
    suspend fun getOrganizationId(): String?
    suspend fun getDeviceToken(): String?
    suspend fun getRtAccessToken(): String?
    suspend fun getRtRefreshToken(): String?
    suspend fun getRtExpiresAt(): Long?
    suspend fun getRtTopic(): String?
    suspend fun hasToken(): Boolean
}

/**
 * Writable view of the realtime session storage.
 *
 * Realtime refreshes can rotate both access and refresh tokens, so reconnects
 * need a way to persist the latest pair back to disk.
 */
interface RealtimeSessionStore {
    suspend fun storeRealtimeSession(
        accessToken: String,
        refreshToken: String,
        expiresAt: Long,
        topic: String,
    )
}

/**
 * Read-only view of playback state for components that only observe
 * playback (e.g. [RealtimeManager] for presence/telemetry).
 *
 * This interface enables JVM unit testing without pulling in ExoPlayer.
 */
interface PlaybackStateSource {
    val playbackState: StateFlow<PlaybackState>
    val positionSeconds: StateFlow<Int>
    val durationSeconds: StateFlow<Int>
    val currentExperienceId: StateFlow<String?>
    fun updatePosition()
    fun reportableSubtitleTracks(): List<String>
}
