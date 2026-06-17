package com.poetics.player.data

import android.content.Context
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.emptyPreferences
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStoreFile
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.google.crypto.tink.config.TinkConfig
import com.poetics.player.network.models.PairResponse
import com.poetics.player.realtime.SecureStorageReader
import kotlinx.coroutines.flow.catch
import kotlinx.coroutines.flow.first
import java.io.IOException

class SecureStorage(context: Context) : SecureStorageReader {
    private val appContext = context.applicationContext
    private val dataStore = PreferenceDataStoreFactory.create(
        produceFile = { appContext.preferencesDataStoreFile("poetics_secure.preferences_pb") }
    )

    init {
        TinkConfig.register()
        // TODO: Replace plain DataStore values with Tink-encrypted payloads backed by Android Keystore.
    }

    private suspend fun readPreferences(): Preferences {
        return dataStore.data
            .catch { exception ->
                if (exception is IOException) {
                    emit(emptyPreferences())
                } else {
                    throw exception
                }
            }
            .first()
    }

    suspend fun savePairing(response: PairResponse) {
        dataStore.edit { preferences ->
            preferences[DEVICE_ID] = response.deviceId
            preferences[ORGANIZATION_ID] = response.organizationId
            response.podId?.let { preferences[POD_ID] = it }
            preferences[DEVICE_TOKEN] = response.deviceToken
            response.realtime?.let { realtime ->
                preferences[RT_ACCESS_TOKEN] = realtime.accessToken
                preferences[RT_REFRESH_TOKEN] = realtime.refreshToken
                preferences[RT_EXPIRES_AT] = realtime.expiresAt
                preferences[RT_TOPIC] = realtime.topic
            }
        }
    }

    suspend fun clearAll() {
        dataStore.edit { it.clear() }
    }

    override suspend fun getDeviceId(): String? = readPreferences()[DEVICE_ID]
    override suspend fun getPodId(): String? = readPreferences()[POD_ID]
    override suspend fun getOrganizationId(): String? = readPreferences()[ORGANIZATION_ID]
    override suspend fun getDeviceToken(): String? = readPreferences()[DEVICE_TOKEN]
    override suspend fun getRtAccessToken(): String? = readPreferences()[RT_ACCESS_TOKEN]
    override suspend fun getRtRefreshToken(): String? = readPreferences()[RT_REFRESH_TOKEN]
    override suspend fun getRtExpiresAt(): Long? = readPreferences()[RT_EXPIRES_AT]
    override suspend fun getRtTopic(): String? = readPreferences()[RT_TOPIC]
    override suspend fun hasToken(): Boolean = getDeviceToken() != null

    companion object {
        private val DEVICE_ID = stringPreferencesKey("device_id")
        private val POD_ID = stringPreferencesKey("pod_id")
        private val ORGANIZATION_ID = stringPreferencesKey("organization_id")
        private val DEVICE_TOKEN = stringPreferencesKey("device_token")
        private val RT_ACCESS_TOKEN = stringPreferencesKey("rt_access_token")
        private val RT_REFRESH_TOKEN = stringPreferencesKey("rt_refresh_token")
        private val RT_EXPIRES_AT = longPreferencesKey("rt_expires_at")
        private val RT_TOPIC = stringPreferencesKey("rt_topic")
    }
}