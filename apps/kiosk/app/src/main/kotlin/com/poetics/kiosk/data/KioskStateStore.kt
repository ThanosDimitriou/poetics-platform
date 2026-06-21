package com.poetics.kiosk.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.poetics.kiosk.Constants
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

/** DataStore instance scoped to the kiosk app. */
private val Context.store: DataStore<Preferences> by preferencesDataStore(
    name = Constants.PREFERENCES_NAME
)

/**
 * Local persistent state for the kiosk target.
 *
 * This is the single source of truth for:
 * - Whether kiosk is armed (will auto-launch on boot/wake).
 * - Which video file is selected for playback.
 * - Whether subtitles are enabled.
 *
 * All reads are via Kotlin Flow for reactive observation.
 * All writes are suspend functions.
 */
class KioskStateStore(private val context: Context) {

    private val armedKey = booleanPreferencesKey(Constants.PREF_KIOSK_ARMED)
    private val videoKey = stringPreferencesKey(Constants.PREF_ARMED_VIDEO)
    private val subtitlesKey = booleanPreferencesKey(Constants.PREF_SUBTITLES_ENABLED)
    private val introKey = booleanPreferencesKey(Constants.PREF_INTRO_ENABLED)

    /** Whether kiosk mode is currently armed. */
    val isArmed: Flow<Boolean> = context.store.data.map { prefs ->
        prefs[armedKey] ?: false
    }

    /** The selected video file name (e.g. "echoes_of_the_deep.mp4"), or null. */
    val selectedVideo: Flow<String?> = context.store.data.map { prefs ->
        prefs[videoKey]
    }

    /** Whether subtitles are enabled for the kiosk playback. */
    val subtitlesEnabled: Flow<Boolean> = context.store.data.map { prefs ->
        prefs[subtitlesKey] ?: false
    }

    /** Whether intro video is enabled. */
    val introEnabled: Flow<Boolean> = context.store.data.map { prefs ->
        prefs[introKey] ?: false
    }

    /** Arm kiosk mode with a specific video file and subtitle preference. */
    suspend fun arm(videoFileName: String, enableSubtitles: Boolean = false) {
        context.store.edit { prefs ->
            prefs[videoKey] = videoFileName
            prefs[subtitlesKey] = enableSubtitles
            prefs[armedKey] = true
        }
    }

    /** Disarm kiosk mode and clear the selected video. */
    suspend fun disarm() {
        context.store.edit { prefs ->
            prefs.remove(videoKey)
            prefs.remove(subtitlesKey)
            prefs.remove(armedKey)
        }
    }

    /** Update subtitle preference without changing other state. */
    suspend fun setSubtitlesEnabled(enabled: Boolean) {
        context.store.edit { prefs ->
            prefs[subtitlesKey] = enabled
        }
    }

    /** Update intro preference without changing other state. */
    suspend fun setIntroEnabled(enabled: Boolean) {
        context.store.edit { prefs ->
            prefs[introKey] = enabled
        }
    }

    /** Clear only the video selection (keep arm state unchanged). */
    suspend fun clearSelection() {
        context.store.edit { prefs ->
            prefs.remove(videoKey)
            prefs.remove(subtitlesKey)
        }
    }
}
