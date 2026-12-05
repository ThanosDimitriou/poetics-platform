package com.poetics.kiosk

import android.app.Application
import android.util.Log

/**
 * Application class for the standalone Poetics Kiosk APK.
 *
 * Initializes global singletons:
 *   - KioskStateStore (persistent DataStore-backed state)
 *   - KioskManager (arm/disarm/lock-task)
 *   - KioskPlaybackEngine (ExoPlayer wrapper)
 *
 * No dashboard dependencies, no network calls, no pairing.
 * Fully offline after initial install.
 */
class KioskApp : Application() {

    /** Persistent state store — initialized once at app start. */
    lateinit var kioskStateStore: com.poetics.kiosk.data.KioskStateStore
        private set

    /** Multi-process-safe playback analytics store — initialized once at app start. */
    lateinit var analyticsStore: com.poetics.kiosk.data.PlaybackAnalyticsStore
        private set

    /** Kiosk manager — arm/disarm/lock-task logic. */
    lateinit var kioskManager: com.poetics.kiosk.domain.KioskManager
        private set

    /** Playback engine — ExoPlayer wrapper for offline video playback. */
    lateinit var playbackEngine: com.poetics.kiosk.playback.KioskPlaybackEngine
        private set

    override fun onCreate() {
        super.onCreate()
        Log.i(TAG, "KioskApp initializing")

        // Create /sdcard/Android/media/com.poetics.kiosk/ (no storage permission needed)
        VideoStorage.ensurePrimaryDir(this)

        kioskStateStore = com.poetics.kiosk.data.KioskStateStore(this)
        analyticsStore = com.poetics.kiosk.data.PlaybackAnalyticsStore(this)
        kioskManager = com.poetics.kiosk.domain.KioskManager(this, kioskStateStore)
        playbackEngine = com.poetics.kiosk.playback.KioskPlaybackEngine(this, analyticsStore = analyticsStore)

        Log.i(TAG, "KioskApp initialized")
    }

    companion object {
        private const val TAG = "KioskApp"
    }
}
