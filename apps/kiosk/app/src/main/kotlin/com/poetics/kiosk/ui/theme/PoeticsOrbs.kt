package com.poetics.kiosk.ui.theme

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.blur
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp

/**
 * Poetics atmospheric orbs — softly glowing, blurred circles at screen edges.
 * Matches the Poetics Pods web dashboard OrbBackground (§7 Design System).
 *
 * Four orbs positioned off-screen with subtle opacity pulse animation.
 * Uses Modifier.blur() for the soft glow (API 31+, minSdk 32).
 */
@Composable
fun PoeticsOrbBackground() {
    val infiniteTransition = rememberInfiniteTransition(label = "orbs")
    val orb1Alpha by infiniteTransition.animateFloat(
        initialValue = 0.12f, targetValue = 0.20f,
        animationSpec = infiniteRepeatable(tween(4000, easing = LinearEasing), RepeatMode.Reverse),
        label = "orb1",
    )
    val orb2Alpha by infiniteTransition.animateFloat(
        initialValue = 0.08f, targetValue = 0.16f,
        animationSpec = infiniteRepeatable(tween(5000, easing = LinearEasing), RepeatMode.Reverse),
        label = "orb2",
    )
    val orb3Alpha by infiniteTransition.animateFloat(
        initialValue = 0.06f, targetValue = 0.14f,
        animationSpec = infiniteRepeatable(tween(4500, easing = LinearEasing), RepeatMode.Reverse),
        label = "orb3",
    )
    val orb4Alpha by infiniteTransition.animateFloat(
        initialValue = 0.10f, targetValue = 0.18f,
        animationSpec = infiniteRepeatable(tween(5500, easing = LinearEasing), RepeatMode.Reverse),
        label = "orb4",
    )

    val density = LocalDensity.current

    Box(modifier = Modifier.fillMaxSize()) {
        // Orb 1 — cobalt blue, top right
        Box(
            modifier = Modifier
                .offset { IntOffset(x = with(density) { 200.dp.roundToPx() }, y = with(density) { (-150).dp.roundToPx() }) }
                .size(600.dp)
                .blur(120.dp)
                .clip(CircleShape)
                .background(OrbBlue.copy(alpha = orb1Alpha)),
        )
        // Orb 2 — violet, middle left
        Box(
            modifier = Modifier
                .offset { IntOffset(x = with(density) { (-200).dp.roundToPx() }, y = with(density) { 120.dp.roundToPx() }) }
                .size(480.dp)
                .blur(120.dp)
                .clip(CircleShape)
                .background(OrbViolet.copy(alpha = orb2Alpha)),
        )
        // Orb 3 — teal, bottom right
        Box(
            modifier = Modifier
                .offset { IntOffset(x = with(density) { 150.dp.roundToPx() }, y = with(density) { 700.dp.roundToPx() }) }
                .size(400.dp)
                .blur(120.dp)
                .clip(CircleShape)
                .background(OrbTeal.copy(alpha = orb3Alpha)),
        )
        // Orb 4 — rose, bottom left
        Box(
            modifier = Modifier
                .offset { IntOffset(x = with(density) { (-180).dp.roundToPx() }, y = with(density) { 520.dp.roundToPx() }) }
                .size(460.dp)
                .blur(120.dp)
                .clip(CircleShape)
                .background(OrbRose.copy(alpha = orb4Alpha)),
        )
    }
}

// Poetics orb colours (from Poetics Pods design tokens)
private val OrbBlue   = Color(0xFF1A2E8F)
private val OrbViolet = Color(0xFF4A1A6B)
private val OrbTeal   = Color(0xFF0E4A3A)
private val OrbRose   = Color(0xFF5A1A2E)
