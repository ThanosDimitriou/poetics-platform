package com.poetics.kiosk.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import com.poetics.kiosk.domain.KioskState
import com.poetics.kiosk.playback.KioskPlaybackEngine
import com.poetics.kiosk.playback.PlaybackState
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
import com.poetics.kiosk.ui.theme.StateDot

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
            .background(PoeticsColors.Paper)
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
                            .align(Alignment.BottomStart)
                            .padding(PoeticsSpace.s32)
                            .clip(PoeticsShapes.Pill)
                            .background(PoeticsColors.PaperDeep)
                            .padding(horizontal = PoeticsSpace.s20, vertical = PoeticsSpace.s8),
                    ) {
                        Text(
                            text = "Long-press for admin · Swipe down to quit",
                            style = PoeticsType.Caption,
                            color = PoeticsColors.InkSoft,
                        )
                    }
                }
            }

            PlaybackState.FINISHED -> {
                StateScreen(
                    heading = "Playback finished",
                    detail = "The video has ended. Open admin to select another or re-arm.",
                    onOpenAdmin = onOpenAdmin,
                )
            }

            PlaybackState.ERROR -> {
                val errorMsg by playbackEngine.errorMessage.collectAsState()
                StateScreen(
                    heading = "Playback error",
                    detail = errorMsg ?: "Unknown error",
                    onOpenAdmin = onOpenAdmin,
                )
            }

            PlaybackState.IDLE -> {
                Box(modifier = Modifier.fillMaxSize()) {
                    PoeticsWordmark(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(start = PoeticsSpace.s64, top = PoeticsSpace.s48),
                        height = 24.dp,
                    )

                    Column(
                        modifier = Modifier
                            .align(Alignment.CenterStart)
                            .padding(horizontal = PoeticsSpace.s64)
                            .widthIn(max = 720.dp),
                    ) {
                        Overline("Kiosk")
                        Spacer(modifier = Modifier.height(PoeticsSpace.s16))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            StateDot(on = kioskState.isArmed)
                            Spacer(modifier = Modifier.width(PoeticsSpace.s16))
                            Text(
                                text = if (kioskState.isArmed) "Armed" else "Disarmed",
                                style = PoeticsType.DisplayL,
                                color = PoeticsColors.Ink,
                            )
                        }
                        Spacer(modifier = Modifier.height(PoeticsSpace.s12))
                        Text(
                            text = if (kioskState.isArmed) kioskState.selectedVideo.orEmpty()
                            else "No video scheduled.",
                            style = PoeticsType.BodyL,
                            color = PoeticsColors.InkSoft,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis,
                        )

                        Spacer(modifier = Modifier.height(PoeticsSpace.s48))

                        if (!showQuitConfirm) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(PoeticsSpace.s24),
                            ) {
                                PoeticsButton(
                                    text = "Open admin",
                                    onClick = onOpenAdmin,
                                    kind = PoeticsButtonKind.Primary,
                                )
                                // Quit (disarms and exits)
                                PoeticsLink(text = "Quit kiosk", onClick = { showQuitConfirm = true })
                            }
                        } else {
                            Hairline()
                            Spacer(modifier = Modifier.height(PoeticsSpace.s24))
                            Text(
                                text = "Quitting disarms the kiosk and exits. Continue?",
                                style = PoeticsType.Title,
                                color = PoeticsColors.Ink,
                            )
                            Spacer(modifier = Modifier.height(PoeticsSpace.s24))
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(PoeticsSpace.s24),
                            ) {
                                PoeticsButton(text = "Quit", onClick = { onQuit() })
                                PoeticsLink(text = "Cancel", onClick = { showQuitConfirm = false })
                            }
                        }
                    }
                }
            }
        }
    }
}

/** Finished / error: a heading, one sentence, one path back to admin. */
@Composable
private fun BoxScope.StateScreen(heading: String, detail: String, onOpenAdmin: () -> Unit) {
    Column(
        modifier = Modifier
            .align(Alignment.CenterStart)
            .padding(horizontal = PoeticsSpace.s64)
            .widthIn(max = 720.dp),
    ) {
        Text(text = heading, style = PoeticsType.DisplayM, color = PoeticsColors.Ink)
        Spacer(modifier = Modifier.height(PoeticsSpace.s16))
        Text(text = detail, style = PoeticsType.BodyL, color = PoeticsColors.InkSoft)
        Spacer(modifier = Modifier.height(PoeticsSpace.s48))
        PoeticsButton(text = "Open admin", onClick = onOpenAdmin, kind = PoeticsButtonKind.Primary)
    }
}
