package com.poetics.player.ui.screens

import android.os.Build
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.res.stringResource
import com.poetics.player.BuildConfig
import com.poetics.player.R
import com.poetics.player.Constants
import com.poetics.player.kiosk.KioskManager
import com.poetics.player.playback.PlaybackState
import com.poetics.player.playback.SubtitleResolver
import com.poetics.player.realtime.ConnectionState
import com.poetics.player.ui.MainViewModel
import com.poetics.player.ui.theme.PoeticsColors

/**
 * On-device admin panel (§6.1).
 *
 * Gated behind a 4-digit PIN (default "0000").
 * Shows diagnostics, unpair button, stop playback, and device info.
 */
@Composable
fun AdminPanel(
    viewModel: MainViewModel,
    kioskManager: KioskManager,
    onDismiss: () -> Unit,
) {
    var pinEntered by remember { mutableStateOf(false) }
    var pinInput by remember { mutableStateOf("") }
    var pinError by remember { mutableStateOf(false) }
    var showOfflineKioskPlaceholder by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(PoeticsColors.Scrim)
            .clickable { onDismiss() },  // Tap scrim to dismiss
        contentAlignment = Alignment.Center,
    ) {
        // Panel card
        Box(
            modifier = Modifier
                .fillMaxWidth(0.7f)
                .clip(RoundedCornerShape(14.dp))
                .background(PoeticsColors.Surface)
                .border(1.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
                .clickable { /* consume click so scrim doesn't close */ }
                .padding(24.dp),
        ) {
            if (!pinEntered) {
                // ── PIN Gate ────────────────────────────────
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
                // ── Admin content ───────────────────────────
                AdminContent(
                    viewModel = viewModel,
                    kioskManager = kioskManager,
                    showOfflineKioskPlaceholder = showOfflineKioskPlaceholder,
                    onOfflineKioskPlaceholderClick = { showOfflineKioskPlaceholder = true },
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
            text = "Enter PIN to access diagnostics",
            style = MaterialTheme.typography.bodyMedium,
            color = PoeticsColors.TextSecondary,
        )

        Spacer(modifier = Modifier.height(24.dp))

        // PIN dots
        Row(
            horizontalArrangement = Arrangement.Center,
        ) {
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
                                .clip(CircleShape)
                                .background(PoeticsColors.Cobalt),
                        )
                    }
                }
                if (i < 3) Spacer(modifier = Modifier.width(8.dp))
            }
        }

        // Hidden text field to capture PIN input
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
    viewModel: MainViewModel,
    kioskManager: KioskManager,
    showOfflineKioskPlaceholder: Boolean,
    onOfflineKioskPlaceholderClick: () -> Unit,
    onDismiss: () -> Unit,
) {
    val playbackState by viewModel.playbackState.collectAsState()
    val realtimeState by viewModel.realtimeState.collectAsState()
    val deviceId by viewModel.deviceId.collectAsState()
    val podId by viewModel.podId.collectAsState()
    val orgId by viewModel.organizationId.collectAsState()
    val lastError by viewModel.lastHeartbeatError.collectAsState()
    val currentVideo by viewModel.playbackManager.currentVideoFileName.collectAsState()
    val rtExpiresAt by viewModel.rtSessionExpiresAt.collectAsState()
    val rtConnectAttempts by viewModel.rtConnectAttempts.collectAsState()

    val videoFiles = remember { SubtitleResolver.listVideoFiles() }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .verticalScroll(rememberScrollState()),
    ) {
        // ── Header ──────────────────────────────────────────
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "Admin Panel",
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

        // ── Pairing Status ──────────────────────────────────
        SectionHeader("Pairing Status")
        DiagRow("Status", "Paired ✓", PoeticsColors.Success)
        DiagRow("Device ID", deviceId?.take(12) ?: "—")
        DiagRow("Pod ID", podId?.take(12) ?: "—")
        DiagRow("Organization", orgId?.take(12) ?: "—")

        SectionDivider()

        // ── Connection ──────────────────────────────────────
        SectionHeader("Connection")
        DiagRow(
            "Realtime",
            when (realtimeState) {
                ConnectionState.CONNECTED    -> "Connected ⚡"
                ConnectionState.CONNECTING   -> "Connecting…"
                ConnectionState.DISCONNECTED -> "Disconnected"
                ConnectionState.UNAVAILABLE  -> "Unavailable (no session)"
            },
            when (realtimeState) {
                ConnectionState.CONNECTED  -> PoeticsColors.Success
                ConnectionState.CONNECTING -> PoeticsColors.Warning
                else -> PoeticsColors.TextTertiary
            },
        )
        // Session expiry diagnostics
        val nowSec = System.currentTimeMillis() / 1000L
        val sessionLabel = when {
            rtExpiresAt == null         -> "No session stored"
            rtExpiresAt!! <= nowSec     -> "EXPIRED ${nowSec - rtExpiresAt!!}s ago ✗"
            rtExpiresAt!! - nowSec < 300 -> "Expires in ${rtExpiresAt!! - nowSec}s (near)"
            else                        -> "Valid (${rtExpiresAt!! - nowSec}s remaining) ✓"
        }
        DiagRow(
            "RT Session",
            sessionLabel,
            when {
                rtExpiresAt == null              -> PoeticsColors.TextTertiary
                rtExpiresAt!! <= nowSec          -> PoeticsColors.Error
                rtExpiresAt!! - nowSec < 300     -> PoeticsColors.Warning
                else                             -> PoeticsColors.Success
            },
        )
        if (rtConnectAttempts > 0) {
            DiagRow(
                "RT Attempts",
                "$rtConnectAttempts failed attempt(s)",
                PoeticsColors.Warning,
            )
        }
        DiagRow("Heartbeat", if (lastError == null) "OK" else "Error: $lastError",
            if (lastError == null) PoeticsColors.Success else PoeticsColors.Error)

        SectionDivider()

        // ── Playback ────────────────────────────────────────
        SectionHeader("Playback")
        DiagRow("State", playbackState.wireValue)
        DiagRow("Current Video", currentVideo ?: "None")
        DiagRow(
            "Video Found",
            if (currentVideo != null) {
                if (SubtitleResolver.videoExists(currentVideo!!)) "Yes ✓" else "No ✗"
            } else "—",
        )

        SectionDivider()

        // ── Video Directory ─────────────────────────────────
        SectionHeader("Video Directory")
        DiagRow("Path", Constants.VIDEO_DIR)
        DiagRow("Files", "${videoFiles.size} video(s)")
        for (file in videoFiles.take(10)) {
            DiagRow("  •", file)
        }
        if (videoFiles.size > 10) {
            DiagRow("", "… and ${videoFiles.size - 10} more")
        }

        SectionDivider()

        // ── Device ──────────────────────────────────────────
        SectionHeader("Device")
        DiagRow("Model", Build.MODEL ?: "Unknown")
        DiagRow("Serial", Build.SERIAL ?: "Unknown")
        DiagRow("Firmware", Build.DISPLAY ?: "Unknown")
        DiagRow("Android", "API ${Build.VERSION.SDK_INT}")
        DiagRow("App Version", BuildConfig.VERSION_NAME)
        DiagRow("Device Owner", if (kioskManager.isDeviceOwner) "Yes ✓" else "No")

        Spacer(modifier = Modifier.height(24.dp))

        // ── Actions ─────────────────────────────────────────
        SectionHeader("Actions")
        Spacer(modifier = Modifier.height(12.dp))

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            // Stop playback
            Button(
                onClick = { viewModel.adminStop() },
                enabled = playbackState != PlaybackState.IDLE,
                colors = ButtonDefaults.buttonColors(
                    containerColor = PoeticsColors.Warning,
                    contentColor = PoeticsColors.Background,
                ),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.weight(1f),
            ) {
                Text("Stop Playback")
            }

            // Unpair
            Button(
                onClick = { viewModel.handleUnpair() },
                colors = ButtonDefaults.buttonColors(
                    containerColor = PoeticsColors.Error,
                    contentColor = PoeticsColors.TextPrimary,
                ),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier.weight(1f),
            ) {
                Text("Unpair Device")
            }
        }

        Spacer(modifier = Modifier.height(20.dp))

        // ── Offline Kiosk ───────────────────────────────────
        SectionHeader(stringResource(R.string.offline_kiosk_title))
        Text(
            text = stringResource(R.string.offline_kiosk_placeholder),
            style = MaterialTheme.typography.bodySmall,
            color = PoeticsColors.TextSecondary,
        )
        Spacer(modifier = Modifier.height(12.dp))
        Button(
            onClick = onOfflineKioskPlaceholderClick,
            colors = ButtonDefaults.buttonColors(
                containerColor = PoeticsColors.SurfaceVariant,
                contentColor = PoeticsColors.TextPrimary,
            ),
            shape = RoundedCornerShape(8.dp),
        ) {
            Text(stringResource(R.string.offline_kiosk_button))
        }
        AnimatedVisibility(
            visible = showOfflineKioskPlaceholder,
            enter = fadeIn(),
            exit = fadeOut(),
        ) {
            Text(
                text = "Placeholder only: we will wire this into local kiosk setup next.",
                style = MaterialTheme.typography.bodySmall,
                color = PoeticsColors.TextTertiary,
                modifier = Modifier.padding(top = 10.dp),
            )
        }
    }
}

// ── Diagnostic row components ───────────────────────────────

@Composable
private fun SectionHeader(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.titleSmall,
        color = PoeticsColors.Cobalt,
        modifier = Modifier.padding(bottom = 8.dp),
    )
}

@Composable
private fun SectionDivider() {
    Spacer(modifier = Modifier.height(12.dp))
    HorizontalDivider(color = PoeticsColors.Border)
    Spacer(modifier = Modifier.height(12.dp))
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
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Text(
            text = label,
            style = MaterialTheme.typography.bodySmall,
            color = PoeticsColors.TextTertiary,
            modifier = Modifier.weight(0.4f),
        )
        Text(
            text = value,
            style = MaterialTheme.typography.bodySmall.copy(fontWeight = FontWeight.Medium),
            color = valueColor,
            textAlign = TextAlign.End,
            modifier = Modifier.weight(0.6f),
        )
    }
}
