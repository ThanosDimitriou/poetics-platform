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
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.poetics.kiosk.Constants
import com.poetics.kiosk.R
import com.poetics.kiosk.domain.KioskManager
import com.poetics.kiosk.playback.KioskPlaybackEngine
import com.poetics.kiosk.playback.SubtitleResolver
import com.poetics.kiosk.playback.VideoFileProvider
import com.poetics.kiosk.playback.VideoFormat
import com.poetics.kiosk.playback.VideoProjection
import com.poetics.kiosk.ui.theme.PoeticsColors
import kotlinx.coroutines.launch
import java.io.File

/**
 * Full-screen kiosk admin panel — Poetics design system, two-column layout.
 */
@Composable
fun AdminScreen(
    kioskManager: KioskManager,
    playbackEngine: KioskPlaybackEngine,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val kioskState by kioskManager.state.collectAsState()
    val videoFiles = remember { VideoFileProvider.listVideos() }
    var selectedVideo by remember { mutableStateOf(kioskState.selectedVideo ?: "") }
    var subtitlesEnabled by remember { mutableStateOf(kioskState.subtitlesEnabled) }
    var introEnabled by remember { mutableStateOf(kioskState.introEnabled) }
    var feedback by remember { mutableStateOf<String?>(null) }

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
                    .padding(horizontal = 28.dp, vertical = 20.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Image(
                    painter = painterResource(id = R.drawable.poetics_kiosk_logo),
                    contentDescription = "Poetics Kiosk",
                    modifier = Modifier.height(22.dp),
                    contentScale = ContentScale.Fit,
                )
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
                                text = "No videos found.\nPlace .mp4 files in\nPoeticsVideos/",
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
                                    VideoFormat.fromFile(File(Constants.VIDEO_DIR, video))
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
                        val introExists = File(Constants.VIDEO_DIR, Constants.INTRO_VIDEO_NAME).exists()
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
    val label = when (format.projection) {
        VideoProjection.EQUIRECT_360 -> "360°"
        VideoProjection.EQUIRECT_180 -> "180°"
        VideoProjection.FLAT -> if (format.usesImmersive) "3D flat" else "flat"
        VideoProjection.EAC -> "EAC"
        VideoProjection.FISHEYE -> "fisheye"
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
