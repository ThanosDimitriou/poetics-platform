package com.poetics.player.realtime

import com.poetics.player.playback.PlaybackState
import kotlinx.coroutines.flow.StateFlow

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

interface PlaybackStateSource {
    val playbackState: StateFlow<PlaybackState>
    val positionSeconds: StateFlow<Int>
    val durationSeconds: StateFlow<Int>
    val positionMs: StateFlow<Long>
    val durationMs: StateFlow<Long>
    val currentExperienceId: StateFlow<String?>
    val bootId: String
    fun updatePosition()
    fun nextTelemetrySeq(): Long
    fun reportableSubtitleTracks(): List<String>
}