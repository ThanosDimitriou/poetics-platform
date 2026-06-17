package com.poetics.player.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable

/**
 * Poetics Pods Material 3 dark theme.
 * Maps the Poetics design tokens to the M3 color scheme.
 */
private val PoeticsDarkColorScheme = darkColorScheme(
    primary = PoeticsColors.Cobalt,
    onPrimary = PoeticsColors.Background,
    primaryContainer = PoeticsColors.CobaltDim,
    onPrimaryContainer = PoeticsColors.TextPrimary,

    secondary = PoeticsColors.TextSecondary,
    onSecondary = PoeticsColors.Background,

    background = PoeticsColors.Background,
    onBackground = PoeticsColors.TextPrimary,

    surface = PoeticsColors.Surface,
    onSurface = PoeticsColors.TextPrimary,
    surfaceVariant = PoeticsColors.SurfaceVariant,
    onSurfaceVariant = PoeticsColors.TextSecondary,

    outline = PoeticsColors.Border,
    outlineVariant = PoeticsColors.BorderSubtle,

    error = PoeticsColors.Error,
    onError = PoeticsColors.Background,

    scrim = PoeticsColors.Scrim,
)

@Composable
fun PoeticsTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = PoeticsDarkColorScheme,
        typography = PoeticsTypography,
        content = content,
    )
}
