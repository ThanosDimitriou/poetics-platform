package com.poetics.player

object Constants {
    const val SUPABASE_URL = BuildConfig.SUPABASE_URL
    const val SUPABASE_ANON_KEY = BuildConfig.SUPABASE_ANON_KEY

    const val HEARTBEAT_URL = "$SUPABASE_URL/functions/v1/device-heartbeat"
    const val ACK_URL = "$SUPABASE_URL/functions/v1/device-ack-command"
    const val PAIR_URL = "$SUPABASE_URL/functions/v1/pair-device"

    const val HEARTBEAT_INTERVAL_MS = 5_000L
    const val HEARTBEAT_PLAYBACK_MS = 1_000L
    const val HEARTBEAT_RELAXED_MS = 10_000L
    const val HEARTBEAT_BACKOFF_MAX_MS = 30_000L
    const val TELEMETRY_BROADCAST_MS = 1_000L
}