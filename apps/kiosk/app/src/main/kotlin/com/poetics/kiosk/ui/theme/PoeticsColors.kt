package com.poetics.kiosk.ui.theme

import androidx.compose.ui.graphics.Color

/**
 * Poetics design tokens: the website's "Aperture" system, dark theme.
 *
 * The kiosk panel is seen in passthrough, so it always uses the dark set
 * (a light paper panel glares in the headset). Seven roles, nothing else:
 * no gradients, no tints of the accent, no glows, no status palette.
 *
 * Lens blue appears only on things that can be pressed (buttons, links,
 * an active switch). Figures, highlights and selections are ink.
 */
object PoeticsColors {
    /** Ground of every screen. */
    val Paper     = Color(0xFF121614)
    /** Secondary ground: a selected row, a dialog, a quiet button fill. */
    val PaperDeep = Color(0xFF1C211E)
    /** 1px hairlines and outlines. Decoration only, never text. */
    val Shade     = Color(0xFF3A423D)
    /** Text, the wordmark, figures, anything highlighted. */
    val Ink       = Color(0xFFF4F5F3)
    /** Overlines, captions, descriptions, disabled text. */
    val InkSoft   = Color(0xFF8A918B)
    /** Only on what can be pressed. */
    val Lens      = Color(0xFF8F9CFF)
    /** Pressed / hover state of a lens control. */
    val LensDeep  = Color(0xFFBCC4FF)

    val Transparent = Color.Transparent
}
