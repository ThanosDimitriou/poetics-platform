package com.poetics.kiosk.data

import com.poetics.kiosk.Constants
import com.poetics.kiosk.domain.PlaybackAnalyticsData
import com.poetics.kiosk.domain.WeekWindowMode
import com.poetics.kiosk.domain.toCsv
import com.poetics.kiosk.domain.toSummary
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test
import org.junit.jupiter.api.io.TempDir
import java.io.File
import java.nio.file.Path
import java.time.Clock
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.time.ZoneOffset
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

class PlaybackAnalyticsStoreTest {

    private class MutableClock(initialDate: LocalDate) : Clock() {
        var instantValue: Instant = initialDate.atStartOfDay(ZoneOffset.UTC).toInstant()
        override fun getZone(): ZoneId = ZoneOffset.UTC
        override fun withZone(zone: ZoneId?): Clock = this
        override fun instant(): Instant = instantValue
        fun setDate(date: LocalDate) {
            instantValue = date.atStartOfDay(ZoneOffset.UTC).toInstant()
        }
    }

    @Test
    fun `recordPlay increments today week and overall`(
        @TempDir tempDir: Path,
    ) {
        val clock = MutableClock(LocalDate.of(2026, 12, 3))
        val store = PlaybackAnalyticsStore(tempDir.toFile(), clock)

        store.recordPlay("genesis_360.mp4")
        store.recordPlay("genesis_360.mp4")

        val summary = store.summary()
        assertEquals(2, summary.totalToday)
        assertEquals(2, summary.totalWeek)
        assertEquals(2, summary.totalOverall)
        assertEquals(1, summary.films.size)
        assertEquals("genesis_360.mp4", summary.films.first().videoFileName)
        assertEquals(2, summary.films.first().today)
        assertEquals(2, summary.films.first().week)
        assertEquals(2, summary.films.first().overall)
    }

    @Test
    fun `rolling 7-day window includes today minus 6 days and excludes today minus 7 days`() {
        val today = LocalDate.of(2026, 12, 10)
        val data = PlaybackAnalyticsData(
            films = mapOf(
                "film_a.mp4" to mapOf(
                    today.toString() to 2,              // today
                    today.minusDays(6).toString() to 3, // day 7 of rolling week (included)
                    today.minusDays(7).toString() to 5, // 8 days ago (excluded from week, included in overall)
                ),
            ),
        )

        val summary = data.toSummary(today, weekMode = WeekWindowMode.ROLLING_7D)
        val film = summary.films.single()
        assertEquals(2, film.today)
        assertEquals(5, film.week)
        assertEquals(10, film.overall)
        assertEquals(2, summary.totalToday)
        assertEquals(5, summary.totalWeek)
        assertEquals(10, summary.totalOverall)
    }

    @Test
    fun `calendar week mode counts Monday through today and excludes previous Sunday`() {
        // 2026-12-03 is a Thursday; Monday of that week is 2026-11-30; previous Sunday is 2026-11-29.
        val thursday = LocalDate.of(2026, 12, 3)
        val data = PlaybackAnalyticsData(
            films = mapOf(
                "film_cal.mp4" to mapOf(
                    "2026-12-03" to 2, // Thursday (today)
                    "2026-11-30" to 3, // Monday (included in calendar week & rolling 7D)
                    "2026-11-29" to 4, // Previous Sunday (excluded from calendar week, included in rolling 7D)
                ),
            ),
        )

        val calSummary = data.toSummary(thursday, weekMode = WeekWindowMode.CALENDAR_WEEK)
        assertEquals(2, calSummary.totalToday)
        assertEquals(5, calSummary.totalWeek)
        assertEquals(9, calSummary.totalOverall)

        val rollingSummary = data.toSummary(thursday, weekMode = WeekWindowMode.ROLLING_7D)
        assertEquals(9, rollingSummary.totalWeek)
    }

    @Test
    fun `midnight rollover resets today while preserving week and overall`(
        @TempDir tempDir: Path,
    ) {
        val day1 = LocalDate.of(2026, 12, 2)
        val day2 = LocalDate.of(2026, 12, 3)
        val clock = MutableClock(day1)
        val store = PlaybackAnalyticsStore(tempDir.toFile(), clock)

        store.recordPlay("odyssey.mp4")
        store.recordPlay("odyssey.mp4")
        assertEquals(2, store.summary().totalToday)

        clock.setDate(day2)
        store.recordPlay("odyssey.mp4")

        val summary = store.summary()
        assertEquals(1, summary.totalToday)
        assertEquals(3, summary.totalWeek)
        assertEquals(3, summary.totalOverall)
    }

    @Test
    fun `summary merges unplayed known videos and sorts by overall descending then name`() {
        val today = LocalDate.of(2026, 12, 3)
        val data = PlaybackAnalyticsData(
            films = mapOf(
                "beta.mp4" to mapOf(today.toString() to 1),
                "gamma.mp4" to mapOf(today.toString() to 4),
            ),
        )

        val summary = data.toSummary(
            today = today,
            knownVideos = listOf("alpha.mp4", "beta.mp4", Constants.INTRO_VIDEO_NAME),
        )

        assertEquals(
            listOf("gamma.mp4", "beta.mp4", "alpha.mp4"),
            summary.films.map { it.videoFileName },
        )
        assertEquals(0, summary.films.last().overall)
        assertEquals(5, summary.totalOverall)
    }

    @Test
    fun `intro video and blank names are never counted`(
        @TempDir tempDir: Path,
    ) {
        val clock = MutableClock(LocalDate.of(2026, 12, 3))
        val store = PlaybackAnalyticsStore(tempDir.toFile(), clock)

        store.recordPlay(Constants.INTRO_VIDEO_NAME)
        store.recordPlay("")
        store.recordPlay("   ")

        val summary = store.summary()
        assertEquals(0, summary.totalOverall)
        assertTrue(summary.films.isEmpty())
    }

    @Test
    fun `cross-instance persistence simulates vr process write and main process refresh`(
        @TempDir tempDir: Path,
    ) {
        val clock = MutableClock(LocalDate.of(2026, 12, 3))
        val mainProcessStore = PlaybackAnalyticsStore(tempDir.toFile(), clock)
        val vrProcessStore = PlaybackAnalyticsStore(tempDir.toFile(), clock)

        vrProcessStore.recordPlay("spatial_360.mp4")
        vrProcessStore.recordPlay("spatial_360.mp4")

        // Before refresh, mainProcessStore holds initial empty snapshot
        assertEquals(0, mainProcessStore.summary().totalOverall)

        // After refresh, mainProcessStore sees :vr writes
        mainProcessStore.refresh()
        assertEquals(2, mainProcessStore.summary().totalOverall)
        assertEquals(2, mainProcessStore.summary().films.single().today)
    }

    @Test
    fun `concurrent writes preserve exact play count`(
        @TempDir tempDir: Path,
    ) {
        val clock = MutableClock(LocalDate.of(2026, 12, 3))
        val store = PlaybackAnalyticsStore(tempDir.toFile(), clock)
        val pool = Executors.newFixedThreadPool(4)
        repeat(40) {
            pool.submit { store.recordPlay("concurrent.mp4") }
        }
        pool.shutdown()
        assertTrue(pool.awaitTermination(10, TimeUnit.SECONDS))

        assertEquals(40, store.summary().totalOverall)
    }

    @Test
    fun `resetFilm and resetAll clear counts and persist`(
        @TempDir tempDir: Path,
    ) {
        val clock = MutableClock(LocalDate.of(2026, 12, 3))
        val store = PlaybackAnalyticsStore(tempDir.toFile(), clock)

        store.recordPlay("film_a.mp4")
        store.recordPlay("film_b.mp4")
        store.recordPlay("film_b.mp4")

        store.resetFilm("film_a.mp4")
        assertEquals(2, store.summary().totalOverall)
        assertEquals(listOf("film_b.mp4"), store.summary().films.map { it.videoFileName })

        store.resetAll()
        assertEquals(0, store.summary().totalOverall)
        assertTrue(store.summary().films.isEmpty())

        // Verify persisted on disk
        val reloaded = PlaybackAnalyticsStore(tempDir.toFile(), clock)
        assertEquals(0, reloaded.summary().totalOverall)
    }

    @Test
    fun `corrupt json on disk recovers gracefully to empty data`(
        @TempDir tempDir: Path,
    ) {
        File(tempDir.toFile(), "playback_analytics.json").writeText("{not valid json")
        val clock = MutableClock(LocalDate.of(2026, 12, 3))
        val store = PlaybackAnalyticsStore(tempDir.toFile(), clock)

        assertEquals(0, store.summary().totalOverall)
        store.recordPlay("recovered.mp4")
        assertEquals(1, store.summary().totalOverall)
    }

    @Test
    fun `toCsv formats header rows and escapes commas and quotes`() {
        val today = LocalDate.of(2026, 12, 3)
        val data = PlaybackAnalyticsData(
            films = mapOf(
                "simple.mp4" to mapOf(today.toString() to 3),
                "act 1, \"prologue\".mp4" to mapOf(today.toString() to 1),
            ),
        )
        val csv = data.toSummary(today).toCsv()
        val expected = buildString {
            append("film,today,week,overall\n")
            append("simple.mp4,3,3,3\n")
            append("\"act 1, \"\"prologue\"\".mp4\",1,1,1\n")
        }
        assertEquals(expected, csv)
    }

    @Test
    fun `exportCsv writes dated csv file to output directory`(
        @TempDir tempDir: Path,
        @TempDir exportDir: Path,
    ) {
        val clock = MutableClock(LocalDate.of(2026, 12, 3))
        val store = PlaybackAnalyticsStore(tempDir.toFile(), clock)
        store.recordPlay("genesis_360.mp4")

        val exported = store.exportCsv(exportDir.toFile())
        assertEquals("analytics_2026-12-03.csv", exported.name)
        assertTrue(exported.exists())
        assertEquals("film,today,week,overall\ngenesis_360.mp4,1,1,1\n", exported.readText())
    }
}
