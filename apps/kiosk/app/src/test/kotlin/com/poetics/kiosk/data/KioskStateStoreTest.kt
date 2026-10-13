package com.poetics.kiosk.data

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.emptyPreferences
import app.cash.turbine.test
import com.poetics.kiosk.domain.KioskState
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test

class KioskStateStoreTest {
    @Test
    fun `arming publishes target subtitles and intro in the same transaction`() = runTest {
        val dataStore = MemoryDataStore()
        val store = KioskStateStore(dataStore)
        store.state.test {
            assertEquals(KioskState(), awaitItem())
            store.arm("Genesis.mp4", enableSubtitles = true, enableIntro = true)
            assertEquals(KioskState(true, "Genesis.mp4", true, true), awaitItem())
            assertEquals(1, dataStore.writes)
            expectNoEvents()
        }
    }

    @Test
    fun `rearming replaces both preferences without retaining the previous intro`() = runTest {
        val store = KioskStateStore(MemoryDataStore())
        store.state.test {
            awaitItem()
            store.arm("first.mp4", true, true)
            awaitItem()
            store.arm("second.mp4", false, false)
            assertEquals(KioskState(true, "second.mp4", false, false), awaitItem())
            expectNoEvents()
        }
    }

    private class MemoryDataStore : DataStore<Preferences> {
        override val data = MutableStateFlow(emptyPreferences())
        var writes = 0
        override suspend fun updateData(transform: suspend (Preferences) -> Preferences): Preferences {
            return transform(data.value).also {
                writes++
                data.value = it
            }
        }
    }
}
