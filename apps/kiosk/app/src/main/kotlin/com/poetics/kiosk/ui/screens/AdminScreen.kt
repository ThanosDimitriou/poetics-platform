package com.poetics.kiosk.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.poetics.kiosk.Constants
import com.poetics.kiosk.VideoStorage
import com.poetics.kiosk.R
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
import com.poetics.kiosk.ui.theme.PoeticsColors
import kotlinx.coroutines.launch
import java.io.File
import java.time.LocalDate

private enum class AdminTab(val label: String) {
    CONTROLS("Controls"),
    ANALYTICS("Analytics"),
}

/**
 * Full-screen kiosk admin panel — Poetics design system, two-column layout.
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

    Box(modifier = Modifier.fillMaxSize().background(PoeticsColors.Background)) {
        Column(modifier = Modifier.fillMaxSize()) {
            // ── Header ──────────────────────────────────
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(
                            colors = listOf(PoeticsColors.Surface, PoeticsColors.Background)
                        )
                    )
                    .padding(horizontal = 28.dp, vertical = 16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(24.dp),
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.poetics_kiosk_logo),
                        contentDescription = "Poetics Kiosk",
                        modifier = Modifier.height(22.dp),
                        contentScale = ContentScale.Fit,
                    )
                    Row(
                        modifier = Modifier
                            .clip(RoundedCornerShape(10.dp))
                            .background(PoeticsColors.Surface)
                            .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(10.dp))
                            .padding(3.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp),
                    ) {
                        AdminTab.entries.forEach { tab ->
                            val selected = tab == activeTab
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (selected) PoeticsColors.CobaltGlow else PoeticsColors.Transparent)
                                    .clickable { activeTab = tab }
                                    .padding(horizontal = 14.dp, vertical = 7.dp),
                            ) {
                                Text(
                                    text = tab.label,
                                    color = if (selected) PoeticsColors.Cobalt else PoeticsColors.TextSecondary,
                                    fontSize = 14.sp,
                                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                                )
                            }
                        }
                    }
                }
                TextButton(onClick = onDismiss) {
                    Text("Close", color = PoeticsColors.Cobalt, fontSize = 16.sp, fontWeight = FontWeight.Medium)
                }
            }
            HorizontalDivider(color = PoeticsColors.Border, thickness = 0.5.dp)

            // ── Feedback ────────────────────────────────
            feedback?.let { msg ->
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(PoeticsColors.CobaltGlow)
                        .padding(horizontal = 28.dp, vertical = 10.dp),
                ) {
                    Text(msg, color = PoeticsColors.Cobalt, fontSize = 14.sp, fontWeight = FontWeight.Medium)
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
                // ── Status card ─────────────────────────────
                Box(modifier = Modifier.padding(horizontal = 24.dp, vertical = 18.dp)) {
                    StatusCard(kioskState)
                }

                // ── Two-column body ─────────────────────────
                Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 24.dp)
                    .padding(bottom = 16.dp),
            ) {
                // ── LEFT: Experiences ───────────────────
                Column(
                    modifier = Modifier
                        .weight(0.52f)
                        .fillMaxHeight()
                        .verticalScroll(rememberScrollState())
                        .padding(end = 12.dp),
                ) {
                    SectionTitle("EXPERIENCES")
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = "${videoFiles.size} files",
                        color = PoeticsColors.TextTertiary,
                        fontSize = 12.sp,
                    )
                    Spacer(modifier = Modifier.height(12.dp))

                    if (videoFiles.isEmpty()) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(PoeticsColors.SurfaceVariant)
                                .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
                                .padding(24.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = "No videos found.\nPlace .mp4 files in\nAndroid/media/com.poetics.kiosk/",
                                color = PoeticsColors.TextTertiary,
                                fontSize = 13.sp,
                                lineHeight = 18.sp,
                            )
                        }
                    } else {
                        Column(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(14.dp))
                                .background(PoeticsColors.Surface.copy(alpha = 0.4f))
                                .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(14.dp)),
                        ) {
                            videoFiles.forEachIndexed { index, video ->
                                val isSelected = video == selectedVideo
                                val fmt = remember(video) {
                                    VideoFormat.fromFile(File(VideoStorage.videoDir(), video))
                                }
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .background(if (isSelected) PoeticsColors.CobaltGlow else PoeticsColors.Transparent)
                                        .clickable { selectedVideo = video }
                                        .padding(horizontal = 16.dp, vertical = 13.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(modifier = Modifier.weight(1f)) {
                                        Text(
                                            text = video,
                                            color = if (isSelected) PoeticsColors.Cobalt else PoeticsColors.TextPrimary,
                                            fontSize = 15.sp,
                                            fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                        )
                                    }
                                    Spacer(modifier = Modifier.width(8.dp))
                                    FormatBadge(fmt)
                                    if (SubtitleResolver.hasSidecar(video)) {
                                        Spacer(modifier = Modifier.width(6.dp))
                                        CCBadge()
                                    }
                                }
                                if (index < videoFiles.lastIndex) {
                                    HorizontalDivider(
                                        color = PoeticsColors.Border,
                                        modifier = Modifier.padding(horizontal = 14.dp),
                                    )
                                }
                            }
                        }
                    }
                    Spacer(modifier = Modifier.height(20.dp))
                }

                // ── RIGHT: Prefs + Actions ──────────────
                Column(
                    modifier = Modifier
                        .weight(0.48f)
                        .fillMaxHeight()
                        .verticalScroll(rememberScrollState())
                        .padding(start = 12.dp),
                ) {
                    // Preferences card
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(PoeticsColors.Surface.copy(alpha = 0.4f))
                            .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
                            .padding(18.dp),
                    ) {
                        SectionTitle("PREFERENCES")

                        Spacer(modifier = Modifier.height(16.dp))

                        // Subtitles
                        ToggleRow(
                            label = "Subtitles",
                            checked = subtitlesEnabled,
                            onCheckedChange = { subtitlesEnabled = it },
                        )
                        if (subtitlesEnabled && selectedVideo.isNotBlank()) {
                            val hasSidecar = SubtitleResolver.hasSidecar(selectedVideo)
                            Text(
                                text = if (hasSidecar) "✓ Sidecar found" else "⚠ No .srt/.vtt",
                                color = if (hasSidecar) PoeticsColors.Success else PoeticsColors.Warning,
                                fontSize = 12.sp,
                                modifier = Modifier.padding(start = 4.dp),
                            )
                        }

                        Spacer(modifier = Modifier.height(20.dp))

                        // Intro Video
                        ToggleRow(
                            label = "Intro Video",
                            checked = introEnabled,
                            onCheckedChange = { introEnabled = it },
                        )
                        val introExists = File(VideoStorage.videoDir(), Constants.INTRO_VIDEO_NAME).exists()
                        Text(
                            text = if (introExists) "✓ intro.mp4 found" else "⚠ intro.mp4 not found",
                            color = if (introExists) PoeticsColors.Success else PoeticsColors.Warning,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(start = 4.dp),
                        )
                    }

                    Spacer(modifier = Modifier.height(24.dp))

                    // Actions card
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(14.dp))
                            .background(PoeticsColors.Surface.copy(alpha = 0.4f))
                            .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
                            .padding(18.dp),
                    ) {
                        SectionTitle("ACTIONS")

                        Spacer(modifier = Modifier.height(16.dp))

                        // Arm + Preview in a row
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            Button(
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
                                colors = ButtonDefaults.buttonColors(
                                    containerColor = PoeticsColors.Cobalt,
                                    contentColor = PoeticsColors.Background,
                                    disabledContainerColor = PoeticsColors.SurfaceVariant,
                                    disabledContentColor = PoeticsColors.TextTertiary,
                                ),
                                shape = RoundedCornerShape(14.dp),
                                modifier = Modifier.weight(1f).height(56.dp)
                                    .then(if (selectedVideo.isNotBlank()) Modifier.shadow(12.dp, RoundedCornerShape(14.dp), ambientColor = PoeticsColors.CobaltGlow) else Modifier),
                            ) {
                                Text("Arm Kiosk", fontSize = 16.sp, fontWeight = FontWeight.Bold)
                            }

                            OutlinedButton(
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
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = PoeticsColors.TextPrimary),
                                shape = RoundedCornerShape(14.dp),
                                border = ButtonDefaults.outlinedButtonBorder(enabled = selectedVideo.isNotBlank()),
                                modifier = Modifier.weight(1f).height(56.dp),
                            ) {
                                Text("Preview", fontSize = 16.sp, fontWeight = FontWeight.Medium)
                            }
                        }

                        Spacer(modifier = Modifier.height(12.dp))

                        // Disarm
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    playbackEngine.stop()
                                    kioskManager.disarm()
                                    selectedVideo = ""
                                    feedback = "Kiosk disarmed"
                                }
                            },
                            enabled = kioskState.isArmed,
                            colors = ButtonDefaults.outlinedButtonColors(contentColor = PoeticsColors.Error),
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth().height(52.dp),
                        ) {
                            Text("Disarm & Stop", fontSize = 16.sp, fontWeight = FontWeight.Medium)
                        }

                        Spacer(modifier = Modifier.height(8.dp))

                        // Clear
                        TextButton(
                            onClick = {
                                selectedVideo = ""
                                scope.launch { kioskManager.clearSelection() }
                                feedback = "Selection cleared"
                            },
                            enabled = selectedVideo.isNotBlank(),
                            modifier = Modifier.fillMaxWidth(),
                        ) {
                            Text(
                                "Clear Selection",
                                color = if (selectedVideo.isNotBlank()) PoeticsColors.TextSecondary else PoeticsColors.TextTertiary,
                                fontSize = 14.sp,
                            )
                        }
                    }
                }
            }
            }
        }
    }
}

// ── Analytics Section ──────────────────────────────────────────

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
            .padding(horizontal = 24.dp, vertical = 20.dp),
    ) {
        // KPI summary row
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            KpiCard(label = "TODAY", value = summary.totalToday, modifier = Modifier.weight(1f))
            KpiCard(label = weekMode.kpiLabel, value = summary.totalWeek, modifier = Modifier.weight(1f))
            KpiCard(label = "OVERALL", value = summary.totalOverall, modifier = Modifier.weight(1f))
        }

        Spacer(modifier = Modifier.height(20.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            SectionTitle("VIEWS PER FILM")
            Row(
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(PoeticsColors.Surface)
                        .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(8.dp))
                        .padding(2.dp),
                    horizontalArrangement = Arrangement.spacedBy(2.dp),
                ) {
                    WeekWindowMode.entries.forEach { mode ->
                        val selected = mode == weekMode
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(if (selected) PoeticsColors.CobaltGlow else PoeticsColors.Transparent)
                                .clickable { onWeekModeChange(mode) }
                                .padding(horizontal = 10.dp, vertical = 5.dp),
                        ) {
                            Text(
                                text = mode.toggleLabel,
                                color = if (selected) PoeticsColors.Cobalt else PoeticsColors.TextSecondary,
                                fontSize = 12.sp,
                                fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                            )
                        }
                    }
                }
                OutlinedButton(
                    onClick = onExportCsv,
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = PoeticsColors.Cobalt),
                    shape = RoundedCornerShape(10.dp),
                ) {
                    Text("Export CSV", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }
                OutlinedButton(
                    onClick = { showResetAllConfirm = true },
                    enabled = summary.totalOverall > 0,
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = PoeticsColors.Error),
                    shape = RoundedCornerShape(10.dp),
                ) {
                    Text("Reset All Counters", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                }
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        if (summary.films.isEmpty()) {
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(PoeticsColors.SurfaceVariant)
                    .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
                    .padding(24.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = "No playback activity recorded yet.",
                    color = PoeticsColors.TextTertiary,
                    fontSize = 14.sp,
                )
            }
        } else {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(14.dp))
                    .background(PoeticsColors.Surface.copy(alpha = 0.4f))
                    .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(14.dp)),
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(PoeticsColors.Surface)
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "FILM",
                        color = PoeticsColors.TextTertiary,
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.weight(1f),
                    )
                    AnalyticsHeaderCell("TODAY")
                    AnalyticsHeaderCell("WEEK")
                    AnalyticsHeaderCell("OVERALL")
                    Spacer(modifier = Modifier.width(64.dp))
                }
                HorizontalDivider(color = PoeticsColors.Border, thickness = 0.5.dp)

                summary.films.forEachIndexed { index, film ->
                    FilmAnalyticsRow(
                        film = film,
                        onResetClick = { pendingResetFilm = film.videoFileName },
                    )
                    if (index < summary.films.lastIndex) {
                        HorizontalDivider(
                            color = PoeticsColors.Border,
                            modifier = Modifier.padding(horizontal = 14.dp),
                        )
                    }
                }
            }
        }
    }

    pendingResetFilm?.let { filmName ->
        AlertDialog(
            onDismissRequest = { pendingResetFilm = null },
            containerColor = PoeticsColors.Surface,
            titleContentColor = PoeticsColors.TextPrimary,
            textContentColor = PoeticsColors.TextSecondary,
            title = { Text("Reset Film Counter?") },
            text = { Text("Clear all recorded views (today, week, and overall) for \"$filmName\"?") },
            confirmButton = {
                TextButton(
                    onClick = {
                        onResetFilm(filmName)
                        pendingResetFilm = null
                    },
                ) {
                    Text("Reset", color = PoeticsColors.Error, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingResetFilm = null }) {
                    Text("Cancel", color = PoeticsColors.TextSecondary)
                }
            },
        )
    }

    if (showResetAllConfirm) {
        AlertDialog(
            onDismissRequest = { showResetAllConfirm = false },
            containerColor = PoeticsColors.Surface,
            titleContentColor = PoeticsColors.TextPrimary,
            textContentColor = PoeticsColors.TextSecondary,
            title = { Text("Reset All Counters?") },
            text = { Text("This will clear all recorded playback counts across every film.") },
            confirmButton = {
                TextButton(
                    onClick = {
                        onResetAll()
                        showResetAllConfirm = false
                    },
                ) {
                    Text("Reset All", color = PoeticsColors.Error, fontWeight = FontWeight.SemiBold)
                }
            },
            dismissButton = {
                TextButton(onClick = { showResetAllConfirm = false }) {
                    Text("Cancel", color = PoeticsColors.TextSecondary)
                }
            },
        )
    }
}

@Composable
private fun KpiCard(label: String, value: Int, modifier: Modifier = Modifier) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(14.dp))
            .background(PoeticsColors.Surface)
            .border(0.5.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
            .padding(horizontal = 18.dp, vertical = 16.dp),
    ) {
        Text(
            text = label,
            color = PoeticsColors.TextTertiary,
            fontSize = 11.sp,
            fontWeight = FontWeight.SemiBold,
            letterSpacing = 0.5.sp,
        )
        Spacer(modifier = Modifier.height(6.dp))
        Text(
            text = value.toString(),
            color = PoeticsColors.TextPrimary,
            fontSize = 26.sp,
            fontWeight = FontWeight.Bold,
        )
    }
}

@Composable
private fun AnalyticsHeaderCell(text: String) {
    Text(
        text = text,
        color = PoeticsColors.TextTertiary,
        fontSize = 11.sp,
        fontWeight = FontWeight.SemiBold,
        textAlign = TextAlign.End,
        modifier = Modifier.width(68.dp),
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
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = film.videoFileName,
            color = PoeticsColors.TextPrimary,
            fontSize = 14.sp,
            fontWeight = FontWeight.Medium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
            modifier = Modifier.weight(1f),
        )
        Text(
            text = film.today.toString(),
            color = PoeticsColors.Cobalt,
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.End,
            modifier = Modifier.width(68.dp),
        )
        Text(
            text = film.week.toString(),
            color = PoeticsColors.TextPrimary,
            fontSize = 14.sp,
            textAlign = TextAlign.End,
            modifier = Modifier.width(68.dp),
        )
        Text(
            text = film.overall.toString(),
            color = PoeticsColors.TextPrimary,
            fontSize = 14.sp,
            fontWeight = FontWeight.SemiBold,
            textAlign = TextAlign.End,
            modifier = Modifier.width(68.dp),
        )
        Box(
            modifier = Modifier.width(64.dp),
            contentAlignment = Alignment.CenterEnd,
        ) {
            TextButton(
                onClick = onResetClick,
                enabled = film.overall > 0,
                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp),
            ) {
                Text(
                    text = "Reset",
                    color = if (film.overall > 0) PoeticsColors.Error else PoeticsColors.TextTertiary,
                    fontSize = 12.sp,
                )
            }
        }
    }
}

// ── Shared Components ──────────────────────────────────────────

@Composable
private fun SectionTitle(text: String) {
    Text(
        text = text,
        color = PoeticsColors.TextSecondary,
        fontSize = 13.sp,
        fontWeight = FontWeight.SemiBold,
        letterSpacing = 0.5.sp,
    )
}

@Composable
private fun ToggleRow(label: String, checked: Boolean, onCheckedChange: (Boolean) -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = label,
            color = PoeticsColors.TextPrimary,
            fontSize = 15.sp,
            modifier = Modifier.weight(1f),
        )
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = PoeticsColors.Cobalt,
                checkedTrackColor = PoeticsColors.CobaltDim,
                uncheckedThumbColor = PoeticsColors.TextTertiary,
                uncheckedTrackColor = PoeticsColors.Surface,
            ),
        )
    }
}

@Composable
private fun FormatBadge(format: VideoFormat) {
    val label = when {
        format.usesImmersive -> "360°"
        else -> "flat"
    }
    val color = if (format.usesImmersive) PoeticsColors.Cobalt else PoeticsColors.TextTertiary
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(5.dp))
            .background(color.copy(alpha = 0.15f))
            .padding(horizontal = 7.dp, vertical = 2.dp),
    ) {
        Text(text = label, color = color, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun CCBadge() {
    Text(
        text = "CC",
        color = PoeticsColors.TextTertiary,
        fontSize = 10.sp,
        fontWeight = FontWeight.Bold,
        modifier = Modifier
            .clip(RoundedCornerShape(3.dp))
            .background(PoeticsColors.Surface)
            .padding(horizontal = 5.dp, vertical = 2.dp),
    )
}

@Composable
private fun StatusCard(state: com.poetics.kiosk.domain.KioskState) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(PoeticsColors.Surface)
            .border(
                1.dp,
                if (state.isArmed) PoeticsColors.Cobalt.copy(alpha = 0.3f) else PoeticsColors.Border,
                RoundedCornerShape(16.dp),
            )
            .padding(22.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Box(
                modifier = Modifier
                    .size(12.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(if (state.isArmed) PoeticsColors.Success else PoeticsColors.TextTertiary),
            )
            Spacer(modifier = Modifier.width(12.dp))
            Text(
                text = if (state.isArmed) "⚡ ARMED" else "Disarmed",
                color = if (state.isArmed) PoeticsColors.Success else PoeticsColors.TextTertiary,
                fontSize = 22.sp,
                fontWeight = FontWeight.Bold,
            )
        }
        if (state.isArmed && !state.selectedVideo.isNullOrBlank()) {
            Spacer(modifier = Modifier.height(10.dp))
            Text(
                text = state.selectedVideo,
                color = PoeticsColors.TextSecondary,
                fontSize = 16.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        if (state.subtitlesEnabled || state.introEnabled) {
            Spacer(modifier = Modifier.height(8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                if (state.subtitlesEnabled) {
                    Text(text = "Subtitles on", color = PoeticsColors.Cobalt, fontSize = 13.sp)
                }
                if (state.introEnabled) {
                    Text(text = "Intro on", color = PoeticsColors.Cobalt, fontSize = 13.sp)
                }
            }
        }
    }
}
