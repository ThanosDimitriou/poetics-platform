package com.poetics.kiosk.data

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import com.poetics.kiosk.Constants
import com.poetics.kiosk.domain.KioskState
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
class KioskStateStore(private val store: DataStore<Preferences>) {
    constructor(context: Context) : this(context.store)

    private val armedKey = booleanPreferencesKey(Constants.PREF_KIOSK_ARMED)
    private val videoKey = stringPreferencesKey(Constants.PREF_ARMED_VIDEO)
    private val subtitlesKey = booleanPreferencesKey(Constants.PREF_SUBTITLES_ENABLED)
    private val introKey = booleanPreferencesKey(Constants.PREF_INTRO_ENABLED)

    /** One snapshot per transaction: never combine independently emitted preference keys. */
    val state: Flow<KioskState> = store.data.map { prefs ->
        KioskState(
            isArmed = prefs[armedKey] ?: false,
            selectedVideo = prefs[videoKey],
            subtitlesEnabled = prefs[subtitlesKey] ?: false,
            introEnabled = prefs[introKey] ?: false,
        )
    }

    /** Whether kiosk mode is currently armed. */
    val isArmed: Flow<Boolean> = state.map { it.isArmed }

    /** The selected video file name (e.g. "echoes_of_the_deep.mp4"), or null. */
    val selectedVideo: Flow<String?> = state.map { it.selectedVideo }

    /** Whether subtitles are enabled for the kiosk playback. */
    val subtitlesEnabled: Flow<Boolean> = state.map { it.subtitlesEnabled }

    /** Whether intro video is enabled. */
    val introEnabled: Flow<Boolean> = state.map { it.introEnabled }

    /** Arm kiosk mode with a specific video file and subtitle preference. */
    suspend fun arm(videoFileName: String, enableSubtitles: Boolean = false, enableIntro: Boolean = false) {
        store.edit { prefs ->
            prefs[videoKey] = videoFileName
            prefs[subtitlesKey] = enableSubtitles
            prefs[introKey] = enableIntro
            prefs[armedKey] = true
        }
    }

    /** Disarm kiosk mode and clear the selected video. */
    suspend fun disarm() {
        store.edit { prefs ->
            prefs.remove(videoKey)
            prefs.remove(subtitlesKey)
            prefs.remove(armedKey)
        }
    }

    /** Update subtitle preference without changing other state. */
    suspend fun setSubtitlesEnabled(enabled: Boolean) {
        store.edit { prefs ->
            prefs[subtitlesKey] = enabled
        }
    }

    /** Update intro preference without changing other state. */
    suspend fun setIntroEnabled(enabled: Boolean) {
        store.edit { prefs ->
            prefs[introKey] = enabled
        }
    }

    /** Clear only the video selection (keep arm state unchanged). */
    suspend fun clearSelection() {
        store.edit { prefs ->
            prefs.remove(videoKey)
            prefs.remove(subtitlesKey)
        }
    }
}
