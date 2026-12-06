package com.poetics.kiosk

/**
 * Kiosk-wide constants.
 * Offline-only: no dashboard URLs, no anon keys, no pairing secrets.
 */
object Constants {
    /**
     * Directory where videos, subtitles and intro.mp4 are placed: the app's own
     * shared-media folder, readable without any storage permission.
     * Always resolve the active folder via [VideoStorage.videoDir].
     */
    const val VIDEO_DIR = "/sdcard/Android/media/com.poetics.kiosk/"

    /**
     * Folder where Meta Horizon managed services (HMS) drops files it deploys to a headset
     * (flat, original file names). Note the space. Readable only with "All files access".
     */
    const val MANAGED_VIDEO_DIR = "/sdcard/Managed files/"

    /** Where files copied by hand (USB / Files app) usually end up. Last fallback, "All files access" only. */
    const val DOWNLOAD_VIDEO_DIR = "/sdcard/Download/"

    /** Pre-2026-12 folder; read only as a fallback when "All files access" is already granted. */
    const val LEGACY_VIDEO_DIR = "/sdcard/PoeticsVideos/"

    /** DataStore preferences file name. */
    const val PREFERENCES_NAME = "poetics_kiosk_prefs"

    /** Key for the armed kiosk target video file name. */
    const val PREF_ARMED_VIDEO = "armed_video_file"

    /** Key for the subtitle enabled flag. */
    const val PREF_SUBTITLES_ENABLED = "subtitles_enabled"

    /** Key for whether kiosk is armed. */
    const val PREF_KIOSK_ARMED = "kiosk_armed"

    /** Admin PIN (default 0000). */
    const val ADMIN_DEFAULT_PIN = "0000"

    /** Intro video file name — hidden from video picker, toggled in admin. */
    const val INTRO_VIDEO_NAME = "intro.mp4"

    /** Key for the intro video enabled flag. */
    const val PREF_INTRO_ENABLED = "intro_enabled"

    /** Long-press duration to open admin panel (ms). */
    const val ADMIN_LONG_PRESS_MS = 3_000L

    /** Supported video extensions. */
    val VIDEO_EXTENSIONS = listOf("mp4", "mkv", "webm")

    /** Supported subtitle extensions. */
    val SUBTITLE_EXTENSIONS = listOf("srt", "vtt")

    /** Application ID. */
    const val APP_ID = "com.poetics.kiosk"
}
