package com.poetics.kiosk.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * Poetics Pods design tokens (§6.2).
 * Dark-first UI. Cobalt accent. Atmospheric, low-chrome.
 *
 * Extracted from the headset app — same token values, no runtime coupling.
 */
object PoeticsColors {
    // ── Surfaces ────────────────────────────────────────────
    val Background       = Color(0xFF09090C)
    val Surface          = Color(0xFF111116)
    val SurfaceVariant   = Color(0xFF141418)
    val CardBackground   = Color(0xFF141418)

    // ── Borders ─────────────────────────────────────────────
    val Border           = Color(0x12FFFFFF)   // white at ~7% opacity
    val BorderSubtle     = Color(0x0AFFFFFF)   // white at ~4%

    // ── Accent ──────────────────────────────────────────────
    val Cobalt           = Color(0xFF6EA8FE)
    val CobaltDim        = Color(0xFF4A7FCC)
    val CobaltGlow       = Color(0x336EA8FE)   // for subtle glows

    // ── Text ────────────────────────────────────────────────
    val TextPrimary      = Color(0xFFF0F0F4)
    val TextSecondary    = Color(0xFF8E8E9A)
    val TextTertiary     = Color(0xFF5A5A66)

    // ── Status ──────────────────────────────────────────────
    val Success          = Color(0xFF4ADE80)
    val Warning          = Color(0xFFFBBF24)
    val Error            = Color(0xFFF87171)

    // ── Misc ────────────────────────────────────────────────
    val Scrim            = Color(0xCC000000)    // 80% black overlay
    val Transparent      = Color.Transparent
}
