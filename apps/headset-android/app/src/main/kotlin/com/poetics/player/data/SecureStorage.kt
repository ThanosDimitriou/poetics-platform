package com.poetics.player.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.google.crypto.tink.Aead
import com.poetics.player.PoeticsApp
import com.poetics.player.realtime.RealtimeSessionStore
import com.poetics.player.realtime.SecureStorageReader
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map
import java.nio.charset.StandardCharsets
import java.util.Base64

/**
 * Encrypted preferences storage using DataStore + Tink AEAD.
 *
 * Values are encrypted with AES-256-GCM before being written to DataStore
 * and decrypted on read. The AEAD keyset is stored in Android Keystore.
 *
 * Stores: device_token, device_id, organization_id, pod_id,
 *         realtime access/refresh tokens, realtime topic, expiry.
 */
private val Context.dataStore: DataStore<Preferences> by preferencesDataStore(
    name = "poetics_secure_prefs"
)

class SecureStorage private constructor(
    private val dataStore: DataStore<Preferences>,
    private val aead: Aead,
) : SecureStorageReader, RealtimeSessionStore {

    // ── Keys ────────────────────────────────────────────────
    private object Keys {
        val DEVICE_TOKEN        = stringPreferencesKey("device_token")
        val DEVICE_ID           = stringPreferencesKey("device_id")
        val ORGANIZATION_ID     = stringPreferencesKey("organization_id")
        val POD_ID              = stringPreferencesKey("pod_id")
        val RT_ACCESS_TOKEN     = stringPreferencesKey("rt_access_token")
        val RT_REFRESH_TOKEN    = stringPreferencesKey("rt_refresh_token")
        val RT_EXPIRES_AT       = longPreferencesKey("rt_expires_at")
        val RT_TOPIC            = stringPreferencesKey("rt_topic")
    }

    // ── Encrypt / Decrypt helpers ───────────────────────────

    private fun encrypt(plaintext: String): String {
        val ciphertext = aead.encrypt(
            plaintext.toByteArray(StandardCharsets.UTF_8),
            ByteArray(0) // no associated data
        )
        return Base64.getEncoder().encodeToString(ciphertext)
    }

    private fun decrypt(encoded: String): String {
        val ciphertext = Base64.getDecoder().decode(encoded)
        val plaintext = aead.decrypt(ciphertext, ByteArray(0))
        return String(plaintext, StandardCharsets.UTF_8)
    }

    private suspend fun putEncrypted(key: Preferences.Key<String>, value: String) {
        dataStore.edit { prefs -> prefs[key] = encrypt(value) }
    }

    private suspend fun getEncrypted(key: Preferences.Key<String>): String? {
        val encoded = dataStore.data.first()[key] ?: return null
        return try {
            decrypt(encoded)
        } catch (e: Exception) {
            // Keyset rotation / corruption — treat as missing
            null
        }
    }

    // ── Public API ──────────────────────────────────────────

    /** Store all pairing data at once after a successful pair-device call. */
    suspend fun storePairingData(
        deviceToken: String,
        deviceId: String,
        organizationId: String,
        podId: String?,
    ) {
        dataStore.edit { prefs ->
            prefs[Keys.DEVICE_TOKEN]     = encrypt(deviceToken)
            prefs[Keys.DEVICE_ID]        = encrypt(deviceId)
            prefs[Keys.ORGANIZATION_ID]  = encrypt(organizationId)
            if (podId != null) {
                prefs[Keys.POD_ID] = encrypt(podId)
            } else {
                prefs.remove(Keys.POD_ID)
            }
        }
    }

    /** Store Realtime session data (access + refresh tokens). */
    override suspend fun storeRealtimeSession(
        accessToken: String,
        refreshToken: String,
        expiresAt: Long,
        topic: String,
    ) {
        dataStore.edit { prefs ->
            prefs[Keys.RT_ACCESS_TOKEN]  = encrypt(accessToken)
            prefs[Keys.RT_REFRESH_TOKEN] = encrypt(refreshToken)
            prefs[Keys.RT_EXPIRES_AT]    = expiresAt
            prefs[Keys.RT_TOPIC]         = encrypt(topic)
        }
    }

    override suspend fun getDeviceToken(): String?     = getEncrypted(Keys.DEVICE_TOKEN)
    override suspend fun getDeviceId(): String?        = getEncrypted(Keys.DEVICE_ID)
    override suspend fun getOrganizationId(): String?  = getEncrypted(Keys.ORGANIZATION_ID)
    override suspend fun getPodId(): String?           = getEncrypted(Keys.POD_ID)
    override suspend fun getRtAccessToken(): String?   = getEncrypted(Keys.RT_ACCESS_TOKEN)
    override suspend fun getRtRefreshToken(): String?  = getEncrypted(Keys.RT_REFRESH_TOKEN)
    override suspend fun getRtTopic(): String?         = getEncrypted(Keys.RT_TOPIC)

    override suspend fun getRtExpiresAt(): Long? =
        dataStore.data.first()[Keys.RT_EXPIRES_AT]

    /** Whether a device_token is stored (i.e. the device is paired). */
    val isPaired: Flow<Boolean> = dataStore.data.map { prefs ->
        prefs[Keys.DEVICE_TOKEN] != null
    }

    override suspend fun hasToken(): Boolean = getDeviceToken() != null

    /** Wipe all stored credentials — called on unpair or 401. */
    suspend fun clearAll() {
        dataStore.edit { it.clear() }
    }

    companion object {
        @Volatile
        private var instance: SecureStorage? = null

        fun getInstance(context: Context): SecureStorage {
            return instance ?: synchronized(this) {
                instance ?: SecureStorage(
                    dataStore = context.dataStore,
                    aead = (context.applicationContext as PoeticsApp).aead,
                ).also { instance = it }
            }
        }
    }
}
