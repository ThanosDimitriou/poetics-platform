package com.poetics.player.playback

data class ResolvedVideoFormat(
    val format: VideoFormat,
    val source: VideoFormatResolutionSource,
)

enum class VideoFormatResolutionSource(val logLabel: String) {
    EXPLICIT_METADATA("explicit metadata"),
    CACHE_HIT("cache hit"),
    FRESH_CLASSIFICATION("fresh classification"),
}