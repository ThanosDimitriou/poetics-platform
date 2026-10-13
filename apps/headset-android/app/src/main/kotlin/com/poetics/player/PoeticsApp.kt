package com.poetics.player

import android.app.Application
import android.util.Log
import com.google.crypto.tink.Aead
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.aead.AeadKeyTemplates
import com.google.crypto.tink.integration.android.AndroidKeysetManager

/**
 * Application entry point.
 * Initialises Tink for encrypted storage and holds app-wide singletons.
 */
class PoeticsApp : Application() {

    private val bundledVideoInstaller = BundledVideoInstaller()

    lateinit var aead: Aead
        private set

    override fun onCreate() {
        super.onCreate()
        instance = this
        initTink()
        // Device smoke tests must not replace shared fleet media.
        if (!BuildConfig.LOCAL_SMOKE) installBundledVideos()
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
