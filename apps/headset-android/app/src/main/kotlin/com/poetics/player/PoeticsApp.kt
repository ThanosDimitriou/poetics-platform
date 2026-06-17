package com.poetics.player

import android.app.Application
import android.util.Log
import com.google.crypto.tink.Aead
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.aead.AeadKeyTemplates
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import com.poetics.player.command.CommandExecutor
import com.poetics.player.data.SecureStorage
import com.poetics.player.network.ApiService
import com.poetics.player.playback.PlaybackManager
import com.poetics.player.realtime.AndroidBatteryInfoProvider
import com.poetics.player.realtime.BatteryInfoProvider
import com.poetics.player.realtime.RealtimeManager

/**
 * Application entry point.
 * Initialises Tink for encrypted storage and holds app-wide singletons.
 *
 * All managers live here (not in MainViewModel) so that the HeartbeatService
 * and any recreated ViewModels always use the same instances.
 */
class PoeticsApp : Application() {

    private val bundledVideoInstaller = BundledVideoInstaller()

    lateinit var aead: Aead
        private set

    // ── App-scoped singletons ──────────────────────────────
    // Lazy so they are created on first access (after onCreate finishes).

    val secureStorage: SecureStorage by lazy { SecureStorage.getInstance(this) }
    val apiService: ApiService by lazy { ApiService() }
    val batteryInfoProvider: BatteryInfoProvider by lazy { AndroidBatteryInfoProvider(this) }
    val playbackManager: PlaybackManager by lazy { PlaybackManager(this) }
    val commandExecutor: CommandExecutor by lazy { CommandExecutor(this, playbackManager, apiService) }
    val realtimeManager: RealtimeManager by lazy {
        RealtimeManager(this, secureStorage, playbackManager, commandExecutor, apiService)
    }

    override fun onCreate() {
        super.onCreate()
        instance = this
        initTink()
        installBundledVideos()
    }

    private fun initTink() {
        AeadConfig.register()
        val keysetHandle = AndroidKeysetManager.Builder()
            .withSharedPref(this, "poetics_keyset", "poetics_keyset_prefs")
            .withKeyTemplate(AeadKeyTemplates.AES256_GCM)
            .withMasterKeyUri("android-keystore://poetics_master_key")
            .build()
            .keysetHandle
        aead = keysetHandle.getPrimitive(Aead::class.java)
    }

    private fun installBundledVideos() {
        runCatching {
            bundledVideoInstaller.install(this)
        }.onFailure { error ->
            Log.w(TAG, "Failed to install bundled videos", error)
        }
    }

    companion object {
        private const val TAG = "PoeticsApp"

        lateinit var instance: PoeticsApp
            private set
    }
}
