package com.poetics.kiosk.domain

import com.poetics.kiosk.Constants
import kotlinx.serialization.Serializable
import java.time.LocalDate

/**
 * Persistent daily playback counts per film.
 *
 * `films[videoFileName][isoDateYYYYMMDD] = count`
 */
@Serializable
data class PlaybackAnalyticsData(
    val version: Int = 1,
    val films: Map<String, Map<String, Int>> = emptyMap(),
)

/**
 * Aggregated playback stats for a single film.
 */
data class FilmPlaybackStats(
    val videoFileName: String,
    val today: Int,
    val week: Int,
    val overall: Int,
)

/**
 * Aggregated playback summary across all films.
 */
data class PlaybackAnalyticsSummary(
    val totalToday: Int,
    val totalWeek: Int,
    val totalOverall: Int,
    val films: List<FilmPlaybackStats>,
)

/**
 * Compute per-film and overall totals for [today], rolling 7-day [week]
 * (`[today.minusDays(6)..today]`), and [overall].
 *
 * Merges recorded films with [knownVideos] (excluding [Constants.INTRO_VIDEO_NAME])
 * and sorts by `overall` descending, then `videoFileName` ascending.
 */
fun PlaybackAnalyticsData.toSummary(
    today: LocalDate,
    knownVideos: List<String> = emptyList(),
): PlaybackAnalyticsSummary {
    val todayStr = today.toString()
    val weekStart = today.minusDays(6)

    val allNames = (films.keys + knownVideos)
        .asSequence()
        .map { it.trim() }
        .filter { it.isNotEmpty() && it != Constants.INTRO_VIDEO_NAME }
        .toSet()

    val stats = allNames.map { name ->
        val dayCounts = films[name].orEmpty()
        val todayCount = dayCounts[todayStr]?.coerceAtLeast(0) ?: 0
        var weekCount = 0
        var overallCount = 0
        for ((dateKey, rawCount) in dayCounts) {
            val count = rawCount.coerceAtLeast(0)
            overallCount += count
            val parsedDate = runCatching { LocalDate.parse(dateKey) }.getOrNull()
            if (parsedDate != null && !parsedDate.isBefore(weekStart) && !parsedDate.isAfter(today)) {
                weekCount += count
            }
        }
        FilmPlaybackStats(
            videoFileName = name,
            today = todayCount,
            week = weekCount,
            overall = overallCount,
        )
    }.sortedWith(
        compareByDescending<FilmPlaybackStats> { it.overall }
            .thenBy { it.videoFileName.lowercase() }
            .thenBy { it.videoFileName }
    )

    return PlaybackAnalyticsSummary(
        totalToday = stats.sumOf { it.today },
        totalWeek = stats.sumOf { it.week },
        totalOverall = stats.sumOf { it.overall },
        films = stats,
    )
}
