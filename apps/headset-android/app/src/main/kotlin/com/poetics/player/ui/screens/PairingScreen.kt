package com.poetics.player.ui.screens

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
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
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.poetics.player.R
import com.poetics.player.ui.PairingCode
import com.poetics.player.ui.theme.PoeticsColors

/**
 * Pairing screen — shows the Poetics logo and an 8-character hexadecimal code input.
 * Dark-first UI following Poetics Pods visual language (§6.2).
 */
@Composable
fun PairingScreen(
    onPair: (String) -> Unit,
    isPairing: Boolean,
    error: String?,
) {
    var code by remember { mutableStateOf("") }
    val focusRequester = remember { FocusRequester() }

    LaunchedEffect(Unit) {
        focusRequester.requestFocus()
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(PoeticsColors.Background),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.Center,
            modifier = Modifier.padding(48.dp),
        ) {
            // ── Logo ────────────────────────────────────────
            Image(
                painter = painterResource(id = R.drawable.poetics_logo),
                contentDescription = "Poetics Logo",
                modifier = Modifier.size(width = 240.dp, height = 82.dp),
            )

            Spacer(modifier = Modifier.height(64.dp))

            // ── Heading ─────────────────────────────────────
            Text(
                text = "Enter Pair Code",
                style = MaterialTheme.typography.headlineMedium,
                color = PoeticsColors.TextPrimary,
            )

            Spacer(modifier = Modifier.height(8.dp))

            Text(
                text = "Enter the 8-character code shown on the operator dashboard",
                style = MaterialTheme.typography.bodyMedium,
                color = PoeticsColors.TextSecondary,
                textAlign = TextAlign.Center,
            )

            Spacer(modifier = Modifier.height(32.dp))

            // ── Code input (8 boxes, grouped 4 + 4) ──────────
            Row(
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                for (i in 0 until PairingCode.LENGTH) {
                    val char = code.getOrNull(i)?.toString() ?: ""
                    val isFocused = i == code.length

                    Box(
                        modifier = Modifier
                            .size(56.dp)
                            .clip(RoundedCornerShape(8.dp))
                            .background(PoeticsColors.SurfaceVariant)
                            .border(
                                width = 1.dp,
                                color = if (isFocused) PoeticsColors.Cobalt else PoeticsColors.Border,
                                shape = RoundedCornerShape(8.dp),
                            ),
                        contentAlignment = Alignment.Center,
                    ) {
                        Text(
                            text = char,
                            style = TextStyle(
                                fontSize = 24.sp,
                                fontWeight = FontWeight.Medium,
                                color = PoeticsColors.TextPrimary,
                                textAlign = TextAlign.Center,
                            ),
                        )
                    }

                    if (i < PairingCode.LENGTH - 1) {
                        Spacer(modifier = Modifier.width(if (i == 3) 16.dp else 8.dp))
                    }
                }
            }

            // Hidden text field to capture input
            BasicTextField(
                value = code,
                onValueChange = { newValue ->
                    val filtered = PairingCode.normalizeInput(newValue)
                    code = filtered
                    if (PairingCode.isValid(filtered) && !isPairing) {
                        onPair(filtered)
                    }
                },
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Ascii,
                    capitalization = KeyboardCapitalization.Characters,
                    imeAction = ImeAction.Done,
                ),
                keyboardActions = KeyboardActions(
                    onDone = {
                        if (PairingCode.isValid(code) && !isPairing) onPair(code)
                    }
                ),
                textStyle = TextStyle(color = PoeticsColors.Transparent),
                cursorBrush = SolidColor(PoeticsColors.Transparent),
                modifier = Modifier
                    .size(1.dp) // Effectively invisible
                    .focusRequester(focusRequester),
            )

            Spacer(modifier = Modifier.height(32.dp))

            // ── Pair button ─────────────────────────────────
            Button(
                onClick = { if (PairingCode.isValid(code)) onPair(code) },
                enabled = PairingCode.isValid(code) && !isPairing,
                colors = ButtonDefaults.buttonColors(
                    containerColor = PoeticsColors.Cobalt,
                    contentColor = PoeticsColors.Background,
                    disabledContainerColor = PoeticsColors.CobaltDim.copy(alpha = 0.3f),
                ),
                shape = RoundedCornerShape(8.dp),
                modifier = Modifier
                    .width(200.dp)
                    .height(48.dp),
            ) {
                if (isPairing) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        color = PoeticsColors.Background,
                        strokeWidth = 2.dp,
                    )
                } else {
                    Text(
                        text = "Pair Device",
                        style = MaterialTheme.typography.labelLarge,
                        color = PoeticsColors.Background,
                    )
                }
            }

            // ── Error ───────────────────────────────────────
            AnimatedVisibility(
                visible = error != null,
                enter = fadeIn(tween(200)),
                exit = fadeOut(tween(200)),
            ) {
                if (error != null) {
                    Spacer(modifier = Modifier.height(16.dp))
                    Text(
                        text = error,
                        style = MaterialTheme.typography.bodyMedium,
                        color = PoeticsColors.Error,
                        textAlign = TextAlign.Center,
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 48.dp),
                    )
                }
            }
        }
    }
}
