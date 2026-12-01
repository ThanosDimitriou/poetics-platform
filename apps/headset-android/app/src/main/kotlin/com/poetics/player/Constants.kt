package com.poetics.player

/**
 * All constants from the headset-client spec §0.1.
 * Safe to ship in the APK — the anon key is a public, publishable key.
 */
object Constants {

    // ── Supabase ────────────────────────────────────────────
    const val SUPABASE_URL = "https://dwgifesmojknuwjgdxgc.supabase.co"

    const val SUPABASE_ANON_KEY =
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9." +
        "eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR3Z2lmZXNtb2prbnV3amdkeGdjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODE2ODk1MzAsImV4cCI6MjA5NzI2NTUzMH0." +
        "PxbofTfAAk3j9e80_w4NZ6grzgQGm75T2ShsN7ESXu0"

    // ── Edge Function URLs ──────────────────────────────────
    const val HEARTBEAT_URL = "$SUPABASE_URL/functions/v1/device-heartbeat"
    const val ACK_URL       = "$SUPABASE_URL/functions/v1/device-ack-command"
    const val PAIR_URL      = "$SUPABASE_URL/functions/v1/pair-device"

    // ── Video ───────────────────────────────────────────────
    const val VIDEO_DIR = "/sdcard/PoeticsVideos/"

    // ── Timing ──────────────────────────────────────────────
    const val HEARTBEAT_INTERVAL_MS       = 5_000L
    const val HEARTBEAT_PLAYBACK_MS       = 1_000L   // DB telemetry cadence while playback is active
    const val HEARTBEAT_RELAXED_MS        = 10_000L   // when Realtime is active
    const val HEARTBEAT_BACKOFF_MAX_MS    = 30_000L
    const val COMMAND_EXPIRY_MS           = 15_000L
    const val OFFLINE_THRESHOLD_MS        = 30_000L
    const val TELEMETRY_BROADCAST_MS      = 1_000L    // Realtime telemetry while playing

    // ── Admin Panel ─────────────────────────────────────────
    const val ADMIN_LONG_PRESS_MS         = 3_000L
    const val ADMIN_DEFAULT_PIN           = "0000"

    // ── App ─────────────────────────────────────────────────
    const val APP_ID = "com.poetics.player"
}
