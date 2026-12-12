package com.poetics.kiosk.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.poetics.kiosk.Constants
import com.poetics.kiosk.VideoStorage
import com.poetics.kiosk.data.PlaybackAnalyticsStore
import com.poetics.kiosk.domain.FilmPlaybackStats
import com.poetics.kiosk.domain.KioskManager
import com.poetics.kiosk.domain.PlaybackAnalyticsSummary
import com.poetics.kiosk.domain.WeekWindowMode
import com.poetics.kiosk.domain.toSummary
import com.poetics.kiosk.playback.KioskPlaybackEngine
import com.poetics.kiosk.playback.SubtitleResolver
import com.poetics.kiosk.playback.VideoFileProvider
import com.poetics.kiosk.playback.VideoFormat
import com.poetics.kiosk.ui.theme.Hairline
import com.poetics.kiosk.ui.theme.Overline
import com.poetics.kiosk.ui.theme.PoeticsButton
import com.poetics.kiosk.ui.theme.PoeticsButtonKind
import com.poetics.kiosk.ui.theme.PoeticsColors
import com.poetics.kiosk.ui.theme.PoeticsLink
import com.poetics.kiosk.ui.theme.PoeticsShapes
import com.poetics.kiosk.ui.theme.PoeticsSpace
import com.poetics.kiosk.ui.theme.PoeticsType
import com.poetics.kiosk.ui.theme.PoeticsWordmark
import com.poetics.kiosk.ui.theme.Segmented
import com.poetics.kiosk.ui.theme.StateDot
import com.poetics.kiosk.ui.theme.Tag
import kotlinx.coroutines.launch
import java.io.File
import java.time.LocalDate

private enum class AdminTab(val label: String) {
    CONTROLS("Controls"),
    ANALYTICS("Analytics"),
}

/** Screen side margin and the gutter between columns. */
private val Margin = PoeticsSpace.s48
private val Gutter = PoeticsSpace.s48

/**
 * Full-screen kiosk admin panel: Poetics "Aperture" system (dark), two columns.
 * Space and 1px hairlines separate content; no cards, no shadows.
 */
@Composable
fun AdminScreen(
    kioskManager: KioskManager,
    playbackEngine: KioskPlaybackEngine,
    analyticsStore: PlaybackAnalyticsStore,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val kioskState by kioskManager.state.collectAsState()
    val analyticsData by analyticsStore.data.collectAsState()
    val videoFiles = remember { VideoFileProvider.listVideos() }
    var activeTab by remember { mutableStateOf(AdminTab.CONTROLS) }
    var weekMode by remember { mutableStateOf(WeekWindowMode.ROLLING_7D) }
    var selectedVideo by remember { mutableStateOf(kioskState.selectedVideo ?: "") }
    var subtitlesEnabled by remember { mutableStateOf(kioskState.subtitlesEnabled) }
    var introEnabled by remember { mutableStateOf(kioskState.introEnabled) }
    var feedback by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(activeTab) {
        analyticsStore.refresh()
    }

    val analyticsSummary = remember(analyticsData, videoFiles, weekMode) {
        analyticsData.toSummary(LocalDate.now(), videoFiles, weekMode)
    }

    Box(modifier = Modifier.fillMaxSize().background(PoeticsColors.Paper)) {
        Column(modifier = Modifier.fillMaxSize()) {
            // ── Header ──────────────────────────────────
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = Margin, vertical = PoeticsSpace.s20),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                PoeticsWordmark(height = 20.dp)
                Spacer(modifier = Modifier.width(PoeticsSpace.s12))
                Overline("Kiosk admin")
                Spacer(modifier = Modifier.width(PoeticsSpace.s48))
                Segmented(
                    options = AdminTab.entries,
                    selected = activeTab,
                    label = { it.label },
                    onSelect = { activeTab = it },
                )
                Spacer(modifier = Modifier.weight(1f))
                PoeticsLink(text = "Close", onClick = onDismiss)
            }
            Hairline()

            // ── Feedback ────────────────────────────────
            feedback?.let { msg ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(PoeticsColors.PaperDeep)
                        .padding(horizontal = Margin, vertical = PoeticsSpace.s12),
                ) {
                    Text(msg, style = PoeticsType.Body, color = PoeticsColors.Ink)
                }
            }

            if (activeTab == AdminTab.ANALYTICS) {
                AnalyticsSection(
                    summary = analyticsSummary,
                    weekMode = weekMode,
                    onWeekModeChange = { weekMode = it },
                    onExportCsv = {
                        val file = analyticsStore.exportCsv(
                            outputDir = VideoStorage.videoDir(),
                            knownVideos = videoFiles,
                            weekMode = weekMode,
                        )
                        feedback = "Exported ${file.absolutePath}"
                    },
                    onResetFilm = { fileName ->
                        analyticsStore.resetFilm(fileName)
                        feedback = "Reset counter for $fileName"
                    },
                    onResetAll = {
                        analyticsStore.resetAll()
                        feedback = "Playback counters reset"
                    },
                )
            } else {
                // ── Status ──────────────────────────────────
                Box(
                    modifier = Modifier.padding(
                        start = Margin, end = Margin,
                        top = PoeticsSpace.s32, bottom = PoeticsSpace.s24,
                    ),
                ) {
                    StatusBlock(kioskState)
                }

                // ── Two-column body ─────────────────────────
                Row(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = Margin)
                        .padding(bottom = PoeticsSpace.s24),
                    horizontalArrangement = Arrangement.spacedBy(Gutter),
                ) {
                    // ── LEFT: Experiences ───────────────────
                    Column(
                        modifier = Modifier
                            .weight(0.52f)
                            .fillMaxHeight()
                            .verticalScroll(rememberScrollState()),
                    ) {
                        SectionHeading(
                            title = "Experiences",
                            detail = "${videoFiles.size} files",
                        )
                        Spacer(modifier = Modifier.height(PoeticsSpace.s16))

                        if (videoFiles.isEmpty()) {
                            Hairline()
                            Text(
                                text = "No videos found.\nPlace .mp4 files in\nAndroid/media/com.poetics.kiosk/",
                                style = PoeticsType.Body,
                                color = PoeticsColors.InkSoft,
                                modifier = Modifier.padding(vertical = PoeticsSpace.s24),
                            )
                            Hairline()
                        } else {
                            Hairline()
                            videoFiles.forEach { video ->
                                val isSelected = video == selectedVideo
                                val fmt = remember(video) {
                                    VideoFormat.fromFile(File(VideoStorage.videoDir(), video))
                                }
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(vertical = PoeticsSpace.s4)
                                        .clip(PoeticsShapes.Small)
                                        .background(if (isSelected) PoeticsColors.PaperDeep else PoeticsColors.Transparent)
                                        .clickable(role = Role.RadioButton) { selectedVideo = video }
                                        .padding(horizontal = PoeticsSpace.s16, vertical = PoeticsSpace.s12),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    StateDot(on = isSelected)
                                    Spacer(modifier = Modifier.width(PoeticsSpace.s16))
                                    Text(
                                        text = video,
                                        style = PoeticsType.BodyL,
                                        color = PoeticsColors.Ink,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        modifier = Modifier.weight(1f),
                                    )
                                    Spacer(modifier = Modifier.width(PoeticsSpace.s12))
                                    Tag(if (fmt.usesImmersive) "360°" else "flat")
                                    if (SubtitleResolver.hasSidecar(video)) {
                                        Spacer(modifier = Modifier.width(PoeticsSpace.s8))
                                        Tag("CC")
                                    }
                                }
                                Hairline()
                            }
                        }
                        Spacer(modifier = Modifier.height(PoeticsSpace.s24))
                    }

                    // ── RIGHT: Preferences + Actions ────────
                    Column(
                        modifier = Modifier
                            .weight(0.48f)
                            .fillMaxHeight()
                            .verticalScroll(rememberScrollState()),
                    ) {
                        SectionHeading(title = "Preferences")
                        Spacer(modifier = Modifier.height(PoeticsSpace.s16))
                        Hairline()

                        // Subtitles
                        ToggleRow(
                            label = "Subtitles",
                            detail = if (subtitlesEnabled && selectedVideo.isNotBlank()) {
                                if (SubtitleResolver.hasSidecar(selectedVideo)) "Sidecar file found"
                                else "No .srt or .vtt file for this video"
                            } else null,
                            checked = subtitlesEnabled,
                            onCheckedChange = { subtitlesEnabled = it },
                        )
                        Hairline()

                        // Intro video
                        val introExists = File(VideoStorage.videoDir(), Constants.INTRO_VIDEO_NAME).exists()
                        ToggleRow(
                            label = "Intro video",
                            detail = if (introExists) "intro.mp4 found" else "intro.mp4 not found",
                            checked = introEnabled,
                            onCheckedChange = { introEnabled = it },
                        )
                        Hairline()

                        Spacer(modifier = Modifier.height(PoeticsSpace.s48))

                        SectionHeading(title = "Actions")
                        Spacer(modifier = Modifier.height(PoeticsSpace.s16))

                        // Arm + Preview in a row
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(PoeticsSpace.s12),
                        ) {
                            PoeticsButton(
                                text = "Arm kiosk",
                                kind = PoeticsButtonKind.Primary,
                                onClick = {
                                    scope.launch {
                                        if (selectedVideo.isBlank()) {
                                            feedback = "Select a video first"
                                            return@launch
                                        }
                                        kioskManager.arm(selectedVideo, subtitlesEnabled, introEnabled)
                                        feedback = "Armed: $selectedVideo"
                                    }
                                },
                                enabled = selectedVideo.isNotBlank(),
                                modifier = Modifier.weight(1f),
                            )

                            PoeticsButton(
                                text = "Preview",
                                onClick = {
                                    scope.launch {
                                        if (selectedVideo.isBlank()) {
                                            feedback = "No video selected"
                                            return@launch
                                        }
                                        val started = playbackEngine.play(selectedVideo, subtitlesEnabled)
                                        feedback = if (started) "Playing: $selectedVideo" else "Failed to play"
                                    }
                                },
                                enabled = selectedVideo.isNotBlank(),
                                modifier = Modifier.weight(1f),
                            )
                        }

                        Spacer(modifier = Modifier.height(PoeticsSpace.s12))

                        // Disarm
                        PoeticsButton(
                            text = "Disarm and stop",
                            onClick = {
                                scope.launch {
                                    playbackEngine.stop()
                                    kioskManager.disarm()
                                    selectedVideo = ""
                                    feedback = "Kiosk disarmed"
                                }
                            },
                            enabled = kioskState.isArmed,
                            modifier = Modifier.fillMaxWidth(),
                        )

                        Spacer(modifier = Modifier.height(PoeticsSpace.s8))

                        // Clear
                        PoeticsLink(
                            text = "Clear selection",
                            onClick = {
                                selectedVideo = ""
                                scope.launch { kioskManager.clearSelection() }
                                feedback = "Selection cleared"
                            },
                            enabled = selectedVideo.isNotBlank(),
                        )
                    }
                }
            }
        }
    }
}

// ── Analytics Section ──────────────────────────────────────────

/** Width of each numeric column in the per-film table. */
private val NumberColumn = 96.dp
private val ResetColumn = 88.dp

@Composable
private fun AnalyticsSection(
    summary: PlaybackAnalyticsSummary,
    weekMode: WeekWindowMode,
    onWeekModeChange: (WeekWindowMode) -> Unit,
    onExportCsv: () -> Unit,
    onResetFilm: (String) -> Unit,
    onResetAll: () -> Unit,
) {
    var pendingResetFilm by remember { mutableStateOf<String?>(null) }
    var showResetAllConfirm by remember { mutableStateOf(false) }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Margin, vertical = PoeticsSpace.s32),
    ) {
        // Totals
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Gutter),
        ) {
            KpiFigure(label = "Today", value = summary.totalToday, modifier = Modifier.weight(1f))
            KpiFigure(label = weekMode.kpiLabel, value = summary.totalWeek, modifier = Modifier.weight(1f))
            KpiFigure(label = "Overall", value = summary.totalOverall, modifier = Modifier.weight(1f))
        }

        Spacer(modifier = Modifier.height(PoeticsSpace.s48))

        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SectionHeading(title = "Views per film", modifier = Modifier.weight(1f))
            Row(
                horizontalArrangement = Arrangement.spacedBy(PoeticsSpace.s12),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Segmented(
                    options = WeekWindowMode.entries,
                    selected = weekMode,
                    label = { it.toggleLabel },
                    onSelect = onWeekModeChange,
                )
                PoeticsButton(text = "Export CSV", onClick = onExportCsv, height = 48.dp)
                PoeticsButton(
                    text = "Reset all counters",
                    onClick = { showResetAllConfirm = true },
                    enabled = summary.totalOverall > 0,
                    height = 48.dp,
                )
            }
        }

        Spacer(modifier = Modifier.height(PoeticsSpace.s16))

        if (summary.films.isEmpty()) {
            Hairline()
            Text(
                text = "No playback activity recorded yet.",
                style = PoeticsType.Body,
                color = PoeticsColors.InkSoft,
                modifier = Modifier.padding(vertical = PoeticsSpace.s24),
            )
            Hairline()
        } else {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = PoeticsSpace.s4, vertical = PoeticsSpace.s12),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Overline("Film", modifier = Modifier.weight(1f))
                AnalyticsHeaderCell("Today")
                AnalyticsHeaderCell("Week")
                AnalyticsHeaderCell("Overall")
                Spacer(modifier = Modifier.width(ResetColumn))
            }
            Hairline()

            summary.films.forEach { film ->
                FilmAnalyticsRow(
                    film = film,
                    onResetClick = { pendingResetFilm = film.videoFileName },
                )
                Hairline()
            }
        }
    }

    pendingResetFilm?.let { filmName ->
        PoeticsConfirmDialog(
            title = "Reset this film's counter?",
            text = "Clear all recorded views (today, week and overall) for \"$filmName\"?",
            confirmLabel = "Reset",
            onConfirm = {
                onResetFilm(filmName)
                pendingResetFilm = null
            },
            onDismiss = { pendingResetFilm = null },
        )
    }

    if (showResetAllConfirm) {
        PoeticsConfirmDialog(
            title = "Reset all counters?",
            text = "This will clear all recorded playback counts across every film.",
            confirmLabel = "Reset all",
            onConfirm = {
                onResetAll()
                showResetAllConfirm = false
            },
            onDismiss = { showResetAllConfirm = false },
        )
    }
}

@Composable
private fun PoeticsConfirmDialog(
    title: String,
    text: String,
    confirmLabel: String,
    onConfirm: () -> Unit,
    onDismiss: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        shape = PoeticsShapes.Lens,
        containerColor = PoeticsColors.PaperDeep,
        titleContentColor = PoeticsColors.Ink,
        textContentColor = PoeticsColors.InkSoft,
        tonalElevation = 0.dp,
        title = { Text(title, style = PoeticsType.DisplayS) },
        text = { Text(text, style = PoeticsType.Body) },
        confirmButton = { PoeticsLink(text = confirmLabel, onClick = onConfirm) },
        dismissButton = { PoeticsLink(text = "Cancel", onClick = onDismiss) },
    )
}

@Composable
private fun KpiFigure(label: String, value: Int, modifier: Modifier = Modifier) {
    Column(modifier = modifier) {
        Hairline()
        Spacer(modifier = Modifier.height(PoeticsSpace.s16))
        Overline(label)
        Spacer(modifier = Modifier.height(PoeticsSpace.s8))
        Text(text = value.toString(), style = PoeticsType.Stat, color = PoeticsColors.Ink)
    }
}

@Composable
private fun AnalyticsHeaderCell(text: String) {
    Text(
        text = text,
        style = PoeticsType.Caption,
        color = PoeticsColors.InkSoft,
        textAlign = TextAlign.End,
        modifier = Modifier.width(NumberColumn),
    )
}

@Composable
private fun FilmAnalyticsRow(
    film: FilmPlaybackStats,
    onResetClick: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = PoeticsSpace.s4, vertical = PoeticsSpace.s8),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = film.videoFileName,
            style = PoeticsType.BodyL,
            color = PoeticsColors.Ink,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        NumberCell(film.today)
        NumberCell(film.week)
        NumberCell(film.overall)
        Box(
            modifier = Modifier.width(ResetColumn),
            contentAlignment = Alignment.CenterEnd,
        ) {
            PoeticsLink(text = "Reset", onClick = onResetClick, enabled = film.overall > 0)
        }
    }
}

@Composable
private fun NumberCell(value: Int) {
    Text(
        text = value.toString(),
        style = PoeticsType.BodyL,
        color = PoeticsColors.Ink,
        textAlign = TextAlign.End,
        modifier = Modifier.width(NumberColumn),
    )
}

// ── Shared Components ──────────────────────────────────────────

/** Section title (Inter Tight 500) with an optional ink-soft detail beside it. */
@Composable
private fun SectionHeading(title: String, modifier: Modifier = Modifier, detail: String? = null) {
    Row(modifier = modifier, verticalAlignment = Alignment.Bottom) {
        Text(text = title, style = PoeticsType.Title, color = PoeticsColors.Ink)
        if (detail != null) {
            Spacer(modifier = Modifier.width(PoeticsSpace.s12))
            Overline(detail)
        }
    }
}

@Composable
private fun ToggleRow(
    label: String,
    detail: String?,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = PoeticsSpace.s16),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = label, style = PoeticsType.BodyL, color = PoeticsColors.Ink)
            if (detail != null) {
                Text(text = detail, style = PoeticsType.Caption, color = PoeticsColors.InkSoft)
            }
        }
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = PoeticsColors.Paper,
                checkedTrackColor = PoeticsColors.Lens,
                checkedBorderColor = PoeticsColors.Lens,
                uncheckedThumbColor = PoeticsColors.InkSoft,
                uncheckedTrackColor = PoeticsColors.Paper,
                uncheckedBorderColor = PoeticsColors.Shade,
            ),
        )
    }
}

@Composable
private fun StatusBlock(state: com.poetics.kiosk.domain.KioskState) {
    Column(modifier = Modifier.fillMaxWidth()) {
        Overline("Status")
        Spacer(modifier = Modifier.height(PoeticsSpace.s8))
        Row(verticalAlignment = Alignment.CenterVertically) {
            StateDot(on = state.isArmed)
            Spacer(modifier = Modifier.width(PoeticsSpace.s16))
            Text(
                text = if (state.isArmed) "Armed" else "Disarmed",
                style = PoeticsType.DisplayM,
                color = PoeticsColors.Ink,
            )
            if (state.isArmed && !state.selectedVideo.isNullOrBlank()) {
                Spacer(modifier = Modifier.width(PoeticsSpace.s24))
                Text(
                    text = state.selectedVideo,
                    style = PoeticsType.BodyL,
                    color = PoeticsColors.InkSoft,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
            }
            if (state.subtitlesEnabled || state.introEnabled) {
                Spacer(modifier = Modifier.width(PoeticsSpace.s24))
                Row(horizontalArrangement = Arrangement.spacedBy(PoeticsSpace.s8)) {
                    if (state.subtitlesEnabled) Tag("Subtitles on")
                    if (state.introEnabled) Tag("Intro on")
                }
            }
        }
    }
}
