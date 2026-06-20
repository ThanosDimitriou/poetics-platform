package com.poetics.kiosk.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.poetics.kiosk.Constants
import com.poetics.kiosk.domain.KioskManager
import com.poetics.kiosk.domain.KioskState
import com.poetics.kiosk.playback.KioskPlaybackEngine
import com.poetics.kiosk.playback.PlaybackState
import com.poetics.kiosk.playback.SubtitleResolver
import com.poetics.kiosk.playback.VideoFileProvider
import com.poetics.kiosk.ui.theme.PoeticsColors
import kotlinx.coroutines.launch

/**
 * Kiosk admin surface — gated behind a 4-digit PIN (default "0000").
 *
 * Admin can:
 *   - List local video files from VIDEO_DIR.
 *   - Select a video for kiosk playback.
 *   - Toggle subtitles on/off.
 *   - Arm or disarm kiosk mode.
 *   - Clear the current selection.
 *   - View diagnostics (device info, arm state).
 */
@Composable
fun AdminScreen(
    kioskManager: KioskManager,
    playbackEngine: KioskPlaybackEngine,
    onDismiss: () -> Unit,
) {
    var pinEntered by remember { mutableStateOf(false) }
    var pinInput by remember { mutableStateOf("") }
    var pinError by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(PoeticsColors.Scrim)
            .clickable { onDismiss() },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .fillMaxWidth(0.85f)
                .clip(RoundedCornerShape(14.dp))
                .background(PoeticsColors.Surface)
                .border(1.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
                .clickable { /* consume click */ }
                .padding(24.dp),
        ) {
            if (!pinEntered) {
                PinGate(
                    pinInput = pinInput,
                    pinError = pinError,
                    onPinChange = { newPin ->
                        pinInput = newPin
                        pinError = false
                        if (newPin.length == 4) {
                            if (newPin == Constants.ADMIN_DEFAULT_PIN) {
                                pinEntered = true
                            } else {
                                pinError = true
                                pinInput = ""
                            }
                        }
                    },
                    onDismiss = onDismiss,
                )
            } else {
                AdminContent(
                    kioskManager = kioskManager,
                    playbackEngine = playbackEngine,
                    onDismiss = onDismiss,
                )
            }
        }
    }
}

@Composable
private fun PinGate(
    pinInput: String,
    pinError: Boolean,
    onPinChange: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    Column(
        horizontalAlignment = Alignment.CenterHorizontally,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Text(
            text = "Admin Access",
            style = MaterialTheme.typography.headlineSmall,
            color = PoeticsColors.TextPrimary,
        )

        Spacer(modifier = Modifier.height(8.dp))

        Text(
            text = "Enter PIN to access kiosk controls",
            style = MaterialTheme.typography.bodyMedium,
            color = PoeticsColors.TextSecondary,
        )

        Spacer(modifier = Modifier.height(24.dp))

        // PIN dots
        Row(horizontalArrangement = Arrangement.Center) {
            for (i in 0 until 4) {
                Box(
                    modifier = Modifier
                        .size(40.dp)
                        .clip(RoundedCornerShape(8.dp))
                        .background(PoeticsColors.SurfaceVariant)
                        .border(
                            1.dp,
                            if (pinError) PoeticsColors.Error else PoeticsColors.Border,
                            RoundedCornerShape(8.dp),
                        ),
                    contentAlignment = Alignment.Center,
                ) {
                    if (i < pinInput.length) {
                        Box(
                            modifier = Modifier
                                .size(12.dp)
                                .clip(RoundedCornerShape(6.dp))
                                .background(PoeticsColors.Cobalt),
                        )
                    }
                }
                if (i < 3) Spacer(modifier = Modifier.width(8.dp))
            }
        }

        BasicTextField(
            value = pinInput,
            onValueChange = { value ->
                onPinChange(value.filter { it.isDigit() }.take(4))
            },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
            textStyle = TextStyle(color = PoeticsColors.Transparent),
            cursorBrush = SolidColor(PoeticsColors.Transparent),
            modifier = Modifier.size(1.dp),
        )

        if (pinError) {
            Spacer(modifier = Modifier.height(12.dp))
            Text(
                text = "Incorrect PIN",
                style = MaterialTheme.typography.bodySmall,
                color = PoeticsColors.Error,
            )
        }

        Spacer(modifier = Modifier.height(24.dp))

        OutlinedButton(
            onClick = onDismiss,
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = PoeticsColors.TextSecondary,
            ),
            shape = RoundedCornerShape(8.dp),
        ) {
            Text("Cancel")
        }
    }
}

@Composable
private fun AdminContent(
    kioskManager: KioskManager,
    playbackEngine: KioskPlaybackEngine,
    onDismiss: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    val kioskState by kioskManager.state.collectAsState()
    val playbackState by playbackEngine.playbackState.collectAsState()
    val currentVideo by playbackEngine.currentVideoFileName.collectAsState()
    val errorMessage by playbackEngine.errorMessage.collectAsState()

    val videoFiles = remember { VideoFileProvider.listVideos() }
    var selectedVideo by remember { mutableStateOf(kioskState.selectedVideo ?: "") }
    var subtitlesEnabled by remember { mutableStateOf(kioskState.subtitlesEnabled) }
    var operationMessage by remember { mutableStateOf<String?>(null) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
    ) {
        // ── Header ──
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "Poetics Kiosk — Admin",
                style = MaterialTheme.typography.headlineSmall,
                color = PoeticsColors.TextPrimary,
            )
            OutlinedButton(
                onClick = onDismiss,
                colors = ButtonDefaults.outlinedButtonColors(
                    contentColor = PoeticsColors.TextSecondary,
                ),
                shape = RoundedCornerShape(8.dp),
            ) {
                Text("Close")
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // Status feedback
        operationMessage?.let { msg ->
            Text(
                text = msg,
                style = MaterialTheme.typography.bodySmall,
                color = PoeticsColors.Cobalt,
            )
            Spacer(modifier = Modifier.height(8.dp))
        }

        // ── Kiosk State ──
        SectionHeader("Kiosk State")
        DiagRow(
            label = "Status",
            value = if (kioskState.isArmed) "ARMED ⚡" else "Disarmed",
            valueColor = if (kioskState.isArmed) PoeticsColors.Success else PoeticsColors.TextTertiary,
        )
        DiagRow(
            label = "Armed Video",
            value = kioskState.selectedVideo ?: "None",
        )
        DiagRow(
            label = "Subtitles",
            value = if (kioskState.subtitlesEnabled) "Enabled" else "Disabled",
        )
        DiagRow(
            label = "Can Auto-Play",
            value = if (kioskState.canAutoPlay) "Yes ✓" else "No",
            valueColor = if (kioskState.canAutoPlay) PoeticsColors.Success else PoeticsColors.TextTertiary,
        )

        SectionDivider()

        // ── Video Selection ──
        SectionHeader("Select Video")
        Text(
            text = "${videoFiles.size} video(s) found in ${Constants.VIDEO_DIR}",
            style = MaterialTheme.typography.bodySmall,
            color = PoeticsColors.TextSecondary,
        )
        Spacer(modifier = Modifier.height(8.dp))

        if (videoFiles.isEmpty()) {
            Text(
                text = "No video files found. Place .mp4/.mkv/.webm files in ${
                    Constants.VIDEO_DIR
                }",
                style = MaterialTheme.typography.bodySmall,
                color = PoeticsColors.Warning,
            )
        } else {
            // Video list in a scrollable sub-section
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 200.dp)
                    .verticalScroll(rememberScrollState()),
            ) {
                videoFiles.forEach { video ->
                    val isSelected = video == selectedVideo
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(6.dp))
                            .background(
                                if (isSelected) PoeticsColors.CobaltGlow
                                else PoeticsColors.Transparent
                            )
                            .clickable { selectedVideo = video }
                            .padding(horizontal = 8.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = if (isSelected) "▸" else " ",
                            style = MaterialTheme.typography.bodySmall,
                            color = if (isSelected) PoeticsColors.Cobalt else PoeticsColors.TextTertiary,
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = video,
                            style = MaterialTheme.typography.bodyMedium,
                            color = if (isSelected) PoeticsColors.Cobalt else PoeticsColors.TextPrimary,
                        )
                        Spacer(modifier = Modifier.weight(1f))
                        if (SubtitleResolver.hasSidecar(video)) {
                            Text(
                                text = "CC",
                                style = MaterialTheme.typography.labelSmall,
                                color = PoeticsColors.TextSecondary,
                            )
                        }
                    }
                }
            }
        }

        SectionDivider()

        // ── Subtitles Toggle ──
        SectionHeader("Subtitles")
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "Enable subtitles",
                style = MaterialTheme.typography.bodyMedium,
                color = PoeticsColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            Switch(
                checked = subtitlesEnabled,
                onCheckedChange = { subtitlesEnabled = it },
                colors = SwitchDefaults.colors(
                    checkedThumbColor = PoeticsColors.Cobalt,
                    checkedTrackColor = PoeticsColors.CobaltDim,
                    uncheckedThumbColor = PoeticsColors.TextTertiary,
                    uncheckedTrackColor = PoeticsColors.SurfaceVariant,
                ),
            )
        }
        if (subtitlesEnabled && selectedVideo.isNotBlank()) {
            val hasSidecar = SubtitleResolver.hasSidecar(selectedVideo)
            Text(
                text = if (hasSidecar) "Sidecar subtitle found ✓" else "No matching .srt/.vtt found",
                style = MaterialTheme.typography.bodySmall,
                color = if (hasSidecar) PoeticsColors.Success else PoeticsColors.Warning,
            )
        }

        SectionDivider()

        // ── Actions ──
        SectionHeader("Actions")
        Spacer(modifier = Modifier.height(12.dp))

        // Arm button
        Button(
            onClick = {
                scope.launch {
                    if (selectedVideo.isBlank()) {
                        operationMessage = "Please select a video first"
                        return@launch
                    }
                    kioskManager.arm(selectedVideo, subtitlesEnabled)
                    operationMessage = "Kiosk armed with: $selectedVideo"
                }
            },
            enabled = selectedVideo.isNotBlank(),
            colors = ButtonDefaults.buttonColors(
                containerColor = PoeticsColors.Cobalt,
                contentColor = PoeticsColors.Background,
            ),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Arm Kiosk")
        }

        Spacer(modifier = Modifier.height(8.dp))

        // Disarm button
        OutlinedButton(
            onClick = {
                scope.launch {
                    playbackEngine.stop()
                    kioskManager.disarm()
                    operationMessage = "Kiosk disarmed"
                }
            },
            enabled = kioskState.isArmed,
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = PoeticsColors.Error,
            ),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Disarm & Stop")
        }

        Spacer(modifier = Modifier.height(8.dp))

        // Clear selection
        OutlinedButton(
            onClick = {
                scope.launch {
                    selectedVideo = ""
                    kioskManager.clearSelection()
                    operationMessage = "Selection cleared"
                }
            },
            enabled = selectedVideo.isNotBlank(),
            colors = ButtonDefaults.outlinedButtonColors(
                contentColor = PoeticsColors.TextSecondary,
            ),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Clear Selection")
        }

        Spacer(modifier = Modifier.height(8.dp))

        // Preview button
        Button(
            onClick = {
                scope.launch {
                    if (selectedVideo.isBlank()) {
                        operationMessage = "No video selected"
                        return@launch
                    }
                    val started = playbackEngine.play(selectedVideo, subtitlesEnabled)
                    operationMessage = if (started) "Playing: $selectedVideo"
                    else "Failed to play: $selectedVideo"
                }
            },
            enabled = selectedVideo.isNotBlank(),
            colors = ButtonDefaults.buttonColors(
                containerColor = PoeticsColors.SurfaceVariant,
                contentColor = PoeticsColors.TextPrimary,
            ),
            shape = RoundedCornerShape(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            Text("Preview Video")
        }

        SectionDivider()

        // ── Playback State ──
        SectionHeader("Playback")
        DiagRow("State", playbackState.name)
        DiagRow("Current", currentVideo ?: "None")
        if (errorMessage != null) {
            DiagRow("Error", errorMessage!!, PoeticsColors.Error)
        }

        SectionDivider()

        // ── Diagnostics ──
        SectionHeader("Device Info")
        DiagRow("Device Owner", if (kioskManager.isDeviceOwner) "Yes ✓" else "No")
        DiagRow("Admin Active", if (kioskManager.isAdminActive) "Yes" else "No")

        Spacer(modifier = Modifier.height(24.dp))
    }
}

@Composable
private fun SectionHeader(text: String) {
    Text(
        text = text,
        style = MaterialTheme.typography.labelLarge,
        color = PoeticsColors.TextSecondary,
        fontWeight = FontWeight.SemiBold,
    )
    Spacer(modifier = Modifier.height(6.dp))
}

@Composable
private fun SectionDivider() {
    Spacer(modifier = Modifier.height(16.dp))
    HorizontalDivider(color = PoeticsColors.Border)
    Spacer(modifier = Modifier.height(16.dp))
}

@Composable
private fun DiagRow(
    label: String,
    value: String,
    valueColor: androidx.compose.ui.graphics.Color = PoeticsColors.TextPrimary,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 3.dp),
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = PoeticsColors.TextSecondary,
            modifier = Modifier.width(140.dp),
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodySmall,
            color = valueColor,
        )
    }
}
