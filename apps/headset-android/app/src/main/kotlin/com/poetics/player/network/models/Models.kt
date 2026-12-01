package com.poetics.player.network.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject

// ═══════════════════════════════════════════════════════════
//  PAIR DEVICE
// ═══════════════════════════════════════════════════════════

@Serializable
data class PairRequest(
    @SerialName("pair_code") val pairCode: String,
    val serial: String,
    val model: String,
    @SerialName("firmware_version") val firmwareVersion: String,
)

@Serializable
data class PairResponse(
    @SerialName("device_id") val deviceId: String,
    @SerialName("organization_id") val organizationId: String,
    @SerialName("device_token") val deviceToken: String,
    @SerialName("pod_id") val podId: String? = null,
    val realtime: RealtimeSession? = null,
)

@Serializable
data class RealtimeSession(
    @SerialName("access_token") val accessToken: String,
    @SerialName("refresh_token") val refreshToken: String,
    @SerialName("expires_at") val expiresAt: Long,
    @SerialName("expires_in") val expiresIn: Long,
    val topic: String,
)

// ═══════════════════════════════════════════════════════════
//  HEARTBEAT
// ═══════════════════════════════════════════════════════════

@Serializable
data class HeartbeatRequest(
    @SerialName("battery_percent") val batteryPercent: Int? = null,
    @SerialName("is_charging") val isCharging: Boolean? = null,
    @SerialName("temperature_celsius") val temperatureCelsius: Float? = null,
    @SerialName("playback_state") val playbackState: String,
    @SerialName("playback_position_seconds") val playbackPositionSeconds: Int? = null,
    @SerialName("playback_duration_seconds") val playbackDurationSeconds: Int? = null,
    @SerialName("current_app_id") val currentAppId: String? = null,
    @SerialName("current_experience_id") val currentExperienceId: String? = null,
    @SerialName("subtitle_tracks") val subtitleTracks: List<String> = emptyList(),
)

@Serializable
data class HeartbeatResponse(
    val ok: Boolean,
    @SerialName("pending_commands") val pendingCommands: List<Command> = emptyList(),
    val kiosk: KioskConfig? = null,
    @SerialName("realtime_topic") val realtimeTopic: String? = null,
    @SerialName("realtime_enabled") val realtimeEnabled: Boolean? = null,
)

// ═══════════════════════════════════════════════════════════
//  COMMANDS
// ═══════════════════════════════════════════════════════════

@Serializable
data class Command(
    val id: String,
    val command: String,
    val payload: JsonObject? = null,
    @SerialName("requested_at") val requestedAt: String? = null,
)

// ═══════════════════════════════════════════════════════════
//  COMMAND ACK
// ═══════════════════════════════════════════════════════════

@Serializable
data class AckRequest(
    @SerialName("command_id") val commandId: String,
    val status: String,
    @SerialName("result") val result: String,
    val error: String? = null,
) {
    constructor(
        commandId: String,
        status: String,
        error: String? = null,
    ) : this(commandId, status, status, error)
}

// ═══════════════════════════════════════════════════════════
//  KIOSK CONFIG
// ═══════════════════════════════════════════════════════════

@Serializable
data class KioskConfig(
    val enabled: Boolean = false,
    val source: String? = null,
    @SerialName("experience_id") val experienceId: String? = null,
    @SerialName("experience_name") val experienceName: String? = null,
    @SerialName("video_file_name") val videoFileName: String? = null,
    @SerialName("intro_video_file_names") val introVideoFileNames: List<String> = emptyList(),
    @SerialName("duration_seconds") val durationSeconds: Int? = null,
    val subtitles: SubtitlePreferences? = null,
)

@Serializable
data class SubtitlePreferences(
    val enabled: Boolean = false,
    val language: String? = null,
) {
    fun normalizedLanguage(): String? {
        return language
            ?.trim()
            ?.replace('_', '-')
            ?.lowercase()
            ?.takeUnless { it.isBlank() || it == "auto" }
    }
}

// ═══════════════════════════════════════════════════════════
//  REALTIME BROADCAST PAYLOADS
// ═══════════════════════════════════════════════════════════

@Serializable
data class TelemetryPayload(
    @SerialName("device_id") val deviceId: String,
    @SerialName("pod_id") val podId: String? = null,
    @SerialName("playback_state") val playbackState: String,
    @SerialName("playback_position_seconds") val playbackPositionSeconds: Int? = null,
    @SerialName("playback_duration_seconds") val playbackDurationSeconds: Int? = null,
    @SerialName("current_experience_id") val currentExperienceId: String? = null,
    @SerialName("battery_percent") val batteryPercent: Int? = null,
    @SerialName("is_charging") val isCharging: Boolean? = null,
    @SerialName("temperature_celsius") val temperatureCelsius: Float? = null,
    @SerialName("subtitle_tracks") val subtitleTracks: List<String> = emptyList(),
    @SerialName("heartbeat_at") val heartbeatAt: String? = null,
)

@Serializable
data class PresenceState(
    @SerialName("device_id") val deviceId: String,
    @SerialName("pod_id") val podId: String? = null,
    @SerialName("playback_state") val playbackState: String,
    @SerialName("playback_position_seconds") val playbackPositionSeconds: Int? = null,
    @SerialName("playback_duration_seconds") val playbackDurationSeconds: Int? = null,
    @SerialName("current_experience_id") val currentExperienceId: String? = null,
    @SerialName("battery_percent") val batteryPercent: Int? = null,
    @SerialName("updated_at") val updatedAt: String? = null,
)

@Serializable
data class BroadcastCommand(
    val id: String,
    @SerialName("device_id") val deviceId: String,
    val command: String,
    val payload: JsonObject? = null,
)
