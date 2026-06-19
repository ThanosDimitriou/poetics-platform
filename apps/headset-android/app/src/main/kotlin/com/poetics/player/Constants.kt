package com.poetics.player

/**
 * All constants from the headset-client spec §0.1.
 * Safe to ship in the APK — the anon key is a public, publishable key.
 */
object Constants {

    // ── Supabase ────────────────────────────────────────────
    // Values injected by Gradle product flavors (local / prod).
    // See app/build.gradle.kts → productFlavors for the actual URLs.
    val SUPABASE_URL: String = BuildConfig.SUPABASE_URL
    val SUPABASE_ANON_KEY: String = BuildConfig.SUPABASE_ANON_KEY

    // ── Edge Function URLs ──────────────────────────────────
    val HEARTBEAT_URL = "$SUPABASE_URL/functions/v1/device-heartbeat"
    val ACK_URL       = "$SUPABASE_URL/functions/v1/device-ack-command"
    val PAIR_URL      = "$SUPABASE_URL/functions/v1/pair-device"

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
