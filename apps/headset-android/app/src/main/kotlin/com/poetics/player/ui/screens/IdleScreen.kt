package com.poetics.player.ui.screens

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.scale
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.poetics.player.network.models.KioskConfig
import com.poetics.player.realtime.ConnectionState
import com.poetics.player.ui.theme.PoeticsColors

/**
 * Idle/Ready screen — shown when the headset is paired but not playing.
 * Displays the Poetics logo with a subtle breathing animation, status info,
 * and kiosk target if set.
 *
 * Admin panel trigger: long-press bottom-right corner (3 seconds).
 */
@Composable
fun IdleScreen(
    podId: String?,
    kioskConfig: KioskConfig?,
    realtimeState: ConnectionState,
    onLongPressAdmin: () -> Unit,
) {
    // Subtle breathing animation on the logo
    val infiniteTransition = rememberInfiniteTransition(label = "breathe")
    val breatheAlpha by infiniteTransition.animateFloat(
        initialValue = 0.7f,
        targetValue = 1.0f,
        animationSpec = infiniteRepeatable(
            animation = tween(3000, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "breatheAlpha",
    )
    val breatheScale by infiniteTransition.animateFloat(
        initialValue = 0.98f,
        targetValue = 1.02f,
        animationSpec = infiniteRepeatable(
            animation = tween(3000, easing = LinearEasing),
            repeatMode = RepeatMode.Reverse,
        ),
        label = "breatheScale",
    )

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black),
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
            modifier = Modifier
                .fillMaxSize()
                .padding(48.dp),
        ) {
            // Status badge
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(14.dp))
                    .background(PoeticsColors.SurfaceVariant)
                    .border(1.dp, PoeticsColors.Border, RoundedCornerShape(14.dp))
                    .padding(horizontal = 24.dp, vertical = 16.dp),
            ) {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                ) {
                    // Ready indicator
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.Center,
                    ) {
                        Box(
                            modifier = Modifier
                                .size(8.dp)
                                .clip(CircleShape)
                                .background(PoeticsColors.Success),
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text(
                            text = "Ready",
                            style = MaterialTheme.typography.titleMedium,
                            color = PoeticsColors.Success,
                        )
                    }

                    // Pod info
                    if (podId != null) {
                        Spacer(modifier = Modifier.height(8.dp))
                        Text(
                            text = "Pod ${podId.take(8)}…",
                            style = MaterialTheme.typography.bodySmall,
                            color = PoeticsColors.TextTertiary,
                        )
                    }

                    // Realtime connection indicator
                    Spacer(modifier = Modifier.height(4.dp))
                    Text(
                        text = when (realtimeState) {
                            ConnectionState.CONNECTED -> "⚡ Live connected"
                            ConnectionState.CONNECTING -> "Connecting…"
                            ConnectionState.DISCONNECTED -> "Polling mode"
                            ConnectionState.UNAVAILABLE -> "Polling mode"
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = when (realtimeState) {
                            ConnectionState.CONNECTED -> PoeticsColors.Cobalt
                            else -> PoeticsColors.TextTertiary
                        },
                    )
                }
            }

            // Kiosk target info
            if (kioskConfig?.enabled == true && kioskConfig.experienceName != null) {
                Spacer(modifier = Modifier.height(24.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(PoeticsColors.CobaltGlow)
                        .padding(horizontal = 16.dp, vertical = 10.dp),
                ) {
                    Text(
                        text = "Kiosk: ${kioskConfig.experienceName}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = PoeticsColors.Cobalt,
                        textAlign = TextAlign.Center,
                    )
                }
            }
        }

        // ── Admin trigger (bottom-right long-press) ─────────
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .pointerInput(Unit) {
                    detectTapGestures(
                        onLongPress = { onLongPressAdmin() }
                    )
                },
        ) {
            OutlinedButton(
                onClick = onLongPressAdmin,
                modifier = Modifier.padding(24.dp),
                contentPadding = PaddingValues(horizontal = 18.dp, vertical = 10.dp),
            ) {
                Text(
                    text = "Admin",
                    style = MaterialTheme.typography.labelLarge,
                )
            }
        }
    }
}
