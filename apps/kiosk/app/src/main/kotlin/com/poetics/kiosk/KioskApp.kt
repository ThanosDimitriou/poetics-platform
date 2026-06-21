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

    /** Kiosk manager — arm/disarm/lock-task logic. */
    lateinit var kioskManager: com.poetics.kiosk.domain.KioskManager
        private set

    /** Playback engine — ExoPlayer wrapper for offline video playback. */
    lateinit var playbackEngine: com.poetics.kiosk.playback.KioskPlaybackEngine
        private set

    override fun onCreate() {
        super.onCreate()
        Log.i(TAG, "KioskApp initializing")

        kioskStateStore = com.poetics.kiosk.data.KioskStateStore(this)
        kioskManager = com.poetics.kiosk.domain.KioskManager(this, kioskStateStore)
        playbackEngine = com.poetics.kiosk.playback.KioskPlaybackEngine(this)

        Thread { provisionBundledIntro() }.start()

        Log.i(TAG, "KioskApp initialized")
    }

    /**
     * Copies the bundled intro video from assets to external storage on first run.
     * Silent no-op if storage is not yet accessible or the file already exists.
     */
    private fun provisionBundledIntro() {
        val dest = java.io.File(Constants.VIDEO_DIR, Constants.INTRO_VIDEO_NAME)
        if (dest.exists()) return
        val dir = dest.parentFile ?: return
        try {
            if (!dir.exists()) dir.mkdirs()
            assets.open("poetics_logo_intro_360.mp4").use { input ->
                dest.outputStream().use { output -> input.copyTo(output) }
            }
            Log.i(TAG, "Provisioned bundled intro → ${dest.absolutePath}")
        } catch (e: Exception) {
            Log.w(TAG, "Could not provision intro (storage may not be accessible yet): ${e.message}")
        }
    }

    companion object {
        private const val TAG = "KioskApp"
    }
}
