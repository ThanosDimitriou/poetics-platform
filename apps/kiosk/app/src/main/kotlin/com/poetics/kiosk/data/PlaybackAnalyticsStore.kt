package com.poetics.kiosk.data

import android.content.Context
import android.util.Log
import com.poetics.kiosk.Constants
import com.poetics.kiosk.domain.PlaybackAnalyticsData
import com.poetics.kiosk.domain.PlaybackAnalyticsSummary
import com.poetics.kiosk.domain.WeekWindowMode
import com.poetics.kiosk.domain.toCsv
import com.poetics.kiosk.domain.toSummary
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.io.RandomAccessFile
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import java.time.Clock
import java.time.LocalDate

/**
 * Multi-process-safe playback analytics store backed by JSON + OS file lock.
 *
 * Required because flat playback runs in the main process (`com.poetics.kiosk`)
 * while 360° spatial playback runs in `:vr` (`com.poetics.kiosk:vr`), and
 * AndroidX Preferences DataStore is not multi-process safe.
 */
class PlaybackAnalyticsStore(
    private val storageDir: File,
    private val clock: Clock = Clock.systemDefaultZone(),
) {
    constructor(context: Context) : this(context.filesDir)

    private val dataFile = File(storageDir, DATA_FILE_NAME)
    private val lockFile = File(storageDir, LOCK_FILE_NAME)
    private val tmpFile = File(storageDir, TMP_FILE_NAME)

    private val inProcessLock = Any()

    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
        prettyPrint = true
    }

    private val _data = MutableStateFlow(withFileLock { readLocked() })
    val data: StateFlow<PlaybackAnalyticsData> = _data.asStateFlow()

    /**
     * Record a single playback event for [videoFileName] under today's date.
     * Ignores blank filenames and [Constants.INTRO_VIDEO_NAME].
     */
    fun recordPlay(videoFileName: String) {
        val cleanName = videoFileName.trim()
        if (cleanName.isEmpty() || cleanName == Constants.INTRO_VIDEO_NAME) return

        val todayKey = LocalDate.now(clock).toString()
        val updated = withFileLock {
            val current = readLocked()
            val filmMap = current.films[cleanName].orEmpty().toMutableMap()
            filmMap[todayKey] = (filmMap[todayKey] ?: 0) + 1
            val nextFilms = current.films.toMutableMap()
            nextFilms[cleanName] = filmMap
            val next = current.copy(films = nextFilms)
            writeLocked(next)
            next
        }
        _data.value = updated
    }

    /** Reset playback counters for all films. */
    fun resetAll() {
        val cleared = withFileLock {
            val empty = PlaybackAnalyticsData()
            writeLocked(empty)
            empty
        }
        _data.value = cleared
    }

    /** Reset playback counters for a single film. */
    fun resetFilm(videoFileName: String) {
        val cleanName = videoFileName.trim()
        if (cleanName.isEmpty()) return

        val updated = withFileLock {
            val current = readLocked()
            if (!current.films.containsKey(cleanName)) return@withFileLock current
            val nextFilms = current.films.toMutableMap()
            nextFilms.remove(cleanName)
            val next = current.copy(films = nextFilms)
            writeLocked(next)
            next
        }
        _data.value = updated
    }

    /** Reload latest analytics from disk (e.g. after `:vr` process exits). */
    fun refresh() {
        _data.value = withFileLock { readLocked() }
    }

    /** Compute summary for today using [clock], [knownVideos], and [weekMode]. */
    fun summary(
        knownVideos: List<String> = emptyList(),
        weekMode: WeekWindowMode = WeekWindowMode.ROLLING_7D,
    ): PlaybackAnalyticsSummary {
        return _data.value.toSummary(LocalDate.now(clock), knownVideos, weekMode)
    }

    /**
     * Export current summary as `analytics_<YYYY-MM-DD>.csv` into [outputDir].
     * Falls back to [storageDir] if [outputDir] cannot be created or written.
     */
    fun exportCsv(
        outputDir: File,
        knownVideos: List<String> = emptyList(),
        weekMode: WeekWindowMode = WeekWindowMode.ROLLING_7D,
    ): File {
        val today = LocalDate.now(clock)
        val csv = summary(knownVideos, weekMode).toCsv()
        val fileName = "analytics_${today}.csv"

        val targetDir = runCatching {
            if (!outputDir.exists()) outputDir.mkdirs()
            if (outputDir.isDirectory && outputDir.canWrite()) outputDir else storageDir
        }.getOrElse { storageDir }

        if (!targetDir.exists()) targetDir.mkdirs()
        val targetFile = File(targetDir, fileName)
        return try {
            targetFile.writeText(csv, Charsets.UTF_8)
            targetFile
        } catch (_: Exception) {
            if (!storageDir.exists()) storageDir.mkdirs()
            val fallbackFile = File(storageDir, fileName)
            fallbackFile.writeText(csv, Charsets.UTF_8)
            fallbackFile
        }
    }

    private fun <T> withFileLock(block: () -> T): T {
        synchronized(inProcessLock) {
            if (!storageDir.exists()) {
                storageDir.mkdirs()
            }
            return RandomAccessFile(lockFile, "rw").use { raf ->
                raf.channel.use { channel ->
                    channel.lock().use {
                        block()
                    }
                }
            }
        }
    }

    private fun readLocked(): PlaybackAnalyticsData {
        if (!dataFile.exists()) return PlaybackAnalyticsData()
        return try {
            val raw = dataFile.readText(Charsets.UTF_8)
            if (raw.isBlank()) PlaybackAnalyticsData()
            else json.decodeFromString<PlaybackAnalyticsData>(raw)
        } catch (e: Exception) {
            Log.w(TAG, "Failed to read $DATA_FILE_NAME, resetting to empty", e)
            PlaybackAnalyticsData()
        }
    }

    private fun writeLocked(value: PlaybackAnalyticsData) {
        val encoded = json.encodeToString(value)
        tmpFile.writeText(encoded, Charsets.UTF_8)
        try {
            Files.move(
                tmpFile.toPath(),
                dataFile.toPath(),
                StandardCopyOption.REPLACE_EXISTING,
                StandardCopyOption.ATOMIC_MOVE,
            )
        } catch (_: Exception) {
            Files.move(
                tmpFile.toPath(),
                dataFile.toPath(),
                StandardCopyOption.REPLACE_EXISTING,
            )
        }
    }

    companion object {
        private const val TAG = "PlaybackAnalyticsStore"
        private const val DATA_FILE_NAME = "playback_analytics.json"
        private const val LOCK_FILE_NAME = "playback_analytics.lock"
        private const val TMP_FILE_NAME = "playback_analytics.json.tmp"
    }
}
