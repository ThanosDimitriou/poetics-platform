package com.poetics.kiosk.ui.screens

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.poetics.kiosk.R
import com.poetics.kiosk.domain.KioskState
import com.poetics.kiosk.playback.KioskPlaybackEngine
import com.poetics.kiosk.playback.PlaybackState
import com.poetics.kiosk.ui.theme.PoeticsColors

/**
 * Main kiosk playback screen.
 *
 * Shows:
 *   - Fullscreen video when playing (ExoPlayer PlayerView).
 *   - Idle state with kiosk info when not playing.
 *   - Finished / error states.
 *
 * Long-press opens the admin panel.
 */
@Composable
fun KioskPlaybackScreen(
    playbackEngine: KioskPlaybackEngine,
    kioskState: KioskState,
    playbackState: PlaybackState,
    onOpenAdmin: () -> Unit,
    onQuit: () -> Unit,
) {
    var showQuitConfirm by remember { mutableStateOf(false) }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(PoeticsColors.Background)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
                onClick = { /* consume clicks */ },
            ),
    ) {
        when (playbackState) {
            PlaybackState.PLAYING, PlaybackState.LOADING, PlaybackState.PAUSED -> {
                // Fullscreen video
                val exoPlayer = playbackEngine.getPlayer()
                if (exoPlayer != null) {
                    AndroidView(
                        factory = { ctx ->
                            PlayerView(ctx).apply {
                                useController = false
                                resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                                setBackgroundColor(android.graphics.Color.BLACK)
                            }
                        },
                        update = { view ->
                            view.player = exoPlayer
                        },
                        modifier = Modifier.fillMaxSize(),
                    )
                }

                // Overlay hint (fades after a few seconds)
                var showHint by remember { mutableStateOf(true) }
                LaunchedEffect(Unit) {
                    kotlinx.coroutines.delay(5_000)
                    showHint = false
                }

                if (showHint) {
                    Box(
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(16.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(PoeticsColors.Scrim)
                            .padding(12.dp),
                    ) {
                        Text(
                            text = "Long-press for admin · Swipe down to quit",
                            style = MaterialTheme.typography.bodySmall,
                            color = PoeticsColors.TextTertiary,
                        )
                    }
                }
            }

            PlaybackState.FINISHED -> {
                Column(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = "Playback Finished",
                        style = MaterialTheme.typography.headlineMedium,
                        color = PoeticsColors.TextSecondary,
                    )
                    Spacer(modifier = Modifier.height(24.dp))
                    Text(
                        text = "The video has ended.\nOpen admin to select another or re-arm.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = PoeticsColors.TextTertiary,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(modifier = Modifier.height(32.dp))
                    ActionButton("Open Admin", onClick = onOpenAdmin)
                }
            }

            PlaybackState.ERROR -> {
                Column(
                    modifier = Modifier.align(Alignment.Center),
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    Text(
                        text = "Playback Error",
                        style = MaterialTheme.typography.headlineMedium,
                        color = PoeticsColors.Error,
                    )
                    Spacer(modifier = Modifier.height(8.dp))
                    val errorMsg by playbackEngine.errorMessage.collectAsState()
                    Text(
                        text = errorMsg ?: "Unknown error",
                        style = MaterialTheme.typography.bodyMedium,
                        color = PoeticsColors.TextTertiary,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(modifier = Modifier.height(32.dp))
                    ActionButton("Open Admin", onClick = onOpenAdmin)
                }
            }

            PlaybackState.IDLE -> {
                // Idle — Poetics branding + atmospheric orbs
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) {
                    Column(
                        modifier = Modifier.padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                    ) {
                        Image(
                            painter = painterResource(id = R.drawable.poetics_logo),
                            contentDescription = "Poetics",
                            modifier = Modifier.size(288.dp),
                            contentScale = ContentScale.Fit,
                        )
                        Spacer(modifier = Modifier.height(10.dp))
                        Text(
                            text = "Kiosk player",
                            style = MaterialTheme.typography.titleMedium,
                            color = PoeticsColors.TextSecondary,
                            fontWeight = FontWeight.Normal,
                        )
                        Spacer(modifier = Modifier.height(36.dp))

                        // Arm status badge
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(24.dp))
                                .background(
                                    if (kioskState.isArmed) PoeticsColors.CobaltGlow
                                    else PoeticsColors.SurfaceVariant
                                )
                                .padding(horizontal = 20.dp, vertical = 12.dp),
                        ) {
                            Text(
                                text = if (kioskState.isArmed) "⚡ Armed — ${kioskState.selectedVideo}"
                                else "Disarmed — No video scheduled",
                                style = MaterialTheme.typography.bodyLarge,
                                color = if (kioskState.isArmed) PoeticsColors.Cobalt
                                else PoeticsColors.TextTertiary,
                                textAlign = TextAlign.Center,
                            )
                        }
                        Spacer(modifier = Modifier.height(48.dp))
                        ActionButton("Open Admin", onClick = onOpenAdmin)

                        Spacer(modifier = Modifier.height(12.dp))

                        // Quit button (disarms and exits)
                        if (!showQuitConfirm) {
                            Text(
                                text = "Quit Kiosk",
                                style = MaterialTheme.typography.bodyMedium,
                                color = PoeticsColors.Error,
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .clickable { showQuitConfirm = true }
                                    .padding(horizontal = 24.dp, vertical = 12.dp),
                            )
                        } else {
                            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                Text(
                                    text = "Quitting will DISARM kiosk and exit. Continue?",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = PoeticsColors.Warning,
                                    textAlign = TextAlign.Center,
                                )
                                Spacer(modifier = Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Text(
                                        text = "Cancel",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = PoeticsColors.TextSecondary,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .clickable { showQuitConfirm = false }
                                            .padding(horizontal = 16.dp, vertical = 8.dp),
                                    )
                                    Text(
                                        text = "Quit",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = PoeticsColors.Error,
                                        modifier = Modifier
                                            .clip(RoundedCornerShape(6.dp))
                                            .clickable { onQuit() }
                                            .padding(horizontal = 16.dp, vertical = 8.dp),
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ActionButton(text: String, onClick: () -> Unit) {
    Text(
        text = text,
        style = MaterialTheme.typography.bodyLarge,
        color = PoeticsColors.Cobalt,
        fontWeight = FontWeight.SemiBold,
        modifier = Modifier
            .clip(RoundedCornerShape(8.dp))
            .background(PoeticsColors.SurfaceVariant)
            .clickable(onClick = onClick)
            .padding(horizontal = 32.dp, vertical = 14.dp),
    )
}
