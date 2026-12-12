package com.poetics.kiosk.ui.theme

import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp
import com.poetics.kiosk.R

// ── Type ────────────────────────────────────────────────────────
//
// Instrument Serif 400 for display (never under 32), tracking -0.02em.
// Inter Tight 400 and 500 for everything else. No italics, no bold beyond
// 500, no capitals, no letter-spacing on text, sentence case everywhere.

val InstrumentSerif = FontFamily(
    Font(R.font.instrument_serif_regular, FontWeight.Normal),
)

@OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
val InterTight = FontFamily(
    Font(
        R.font.inter_tight_variable,
        FontWeight.Normal,
        variationSettings = FontVariation.Settings(FontVariation.weight(400)),
    ),
    Font(
        R.font.inter_tight_variable,
        FontWeight.Medium,
        variationSettings = FontVariation.Settings(FontVariation.weight(500)),
    ),
)

/** The website's type scale (web px → sp). */
object PoeticsType {
    /** Feature figures (analytics totals). */
    val Stat = TextStyle(
        fontFamily = InstrumentSerif, fontWeight = FontWeight.Normal,
        fontSize = 64.sp, lineHeight = 64.sp, letterSpacing = (-0.02).em,
    )
    /** Idle and end-state headings. */
    val DisplayL = TextStyle(
        fontFamily = InstrumentSerif, fontWeight = FontWeight.Normal,
        fontSize = 68.sp, lineHeight = 71.sp, letterSpacing = (-0.02).em,
    )
    /** Screen and status headings. */
    val DisplayM = TextStyle(
        fontFamily = InstrumentSerif, fontWeight = FontWeight.Normal,
        fontSize = 44.sp, lineHeight = 48.sp, letterSpacing = (-0.02).em,
    )
    /** Smallest display size the system allows. */
    val DisplayS = TextStyle(
        fontFamily = InstrumentSerif, fontWeight = FontWeight.Normal,
        fontSize = 32.sp, lineHeight = 36.sp, letterSpacing = (-0.02).em,
    )
    /** Column, row and section titles. */
    val Title = TextStyle(
        fontFamily = InterTight, fontWeight = FontWeight.Medium,
        fontSize = 20.sp, lineHeight = 26.sp,
    )
    /** Leads, list rows, button labels. */
    val BodyL = TextStyle(
        fontFamily = InterTight, fontWeight = FontWeight.Normal,
        fontSize = 18.sp, lineHeight = 27.sp,
    )
    /** Descriptions. */
    val Body = TextStyle(
        fontFamily = InterTight, fontWeight = FontWeight.Normal,
        fontSize = 16.sp, lineHeight = 25.sp,
    )
    /** Overlines, captions, table headers, tags. */
    val Caption = TextStyle(
        fontFamily = InterTight, fontWeight = FontWeight.Normal,
        fontSize = 14.sp, lineHeight = 21.sp,
    )
}

// ── Shape ───────────────────────────────────────────────────────
//
// Three radii, nothing else.

object PoeticsShapes {
    /** Buttons, tags, segmented controls. */
    val Pill = RoundedCornerShape(percent = 50)
    /** Large modules: dialogs. */
    val Lens = RoundedCornerShape(48.dp)
    /** Fields, list cells, a selected row. */
    val Small = RoundedCornerShape(18.dp)
}

// ── Spacing ─────────────────────────────────────────────────────
//
// The website scale. The same relationship always gets the same gap.

object PoeticsSpace {
    val s4 = 4.dp
    val s8 = 8.dp
    val s12 = 12.dp
    val s16 = 16.dp
    val s20 = 20.dp
    val s24 = 24.dp
    val s32 = 32.dp
    val s48 = 48.dp
    val s64 = 64.dp
    val s80 = 80.dp
    val s96 = 96.dp

    /** 1px hairline. */
    val Hairline = 1.dp
    /** Comfortable touch / pointer target in the headset. */
    val Target = 48.dp
}

/**
 * Kiosk theme: Aperture dark roles mapped onto Material 3, so stock
 * components (dialogs, switches, text buttons) pick up the system too.
 */
@Composable
fun PoeticsKioskTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            background = PoeticsColors.Paper,
            onBackground = PoeticsColors.Ink,
            surface = PoeticsColors.Paper,
            onSurface = PoeticsColors.Ink,
            surfaceVariant = PoeticsColors.PaperDeep,
            onSurfaceVariant = PoeticsColors.InkSoft,
            surfaceContainerHigh = PoeticsColors.PaperDeep,
            primary = PoeticsColors.Lens,
            onPrimary = PoeticsColors.Paper,
            secondary = PoeticsColors.Ink,
            onSecondary = PoeticsColors.Paper,
            outline = PoeticsColors.Shade,
            outlineVariant = PoeticsColors.Shade,
            error = PoeticsColors.Ink,
            onError = PoeticsColors.Paper,
        ),
        typography = Typography(
            displayLarge = PoeticsType.DisplayL,
            displayMedium = PoeticsType.DisplayM,
            displaySmall = PoeticsType.DisplayS,
            headlineLarge = PoeticsType.DisplayM,
            headlineMedium = PoeticsType.DisplayS,
            headlineSmall = PoeticsType.DisplayS,
            titleLarge = PoeticsType.Title,
            titleMedium = PoeticsType.Title,
            titleSmall = PoeticsType.Body.copy(fontWeight = FontWeight.Medium),
            bodyLarge = PoeticsType.BodyL,
            bodyMedium = PoeticsType.Body,
            bodySmall = PoeticsType.Caption,
            labelLarge = PoeticsType.Body.copy(fontWeight = FontWeight.Medium),
            labelMedium = PoeticsType.Caption,
            labelSmall = PoeticsType.Caption,
        ),
        shapes = Shapes(
            extraSmall = PoeticsShapes.Small,
            small = PoeticsShapes.Small,
            medium = PoeticsShapes.Small,
            large = PoeticsShapes.Lens,
            extraLarge = PoeticsShapes.Lens,
        ),
        content = content,
    )
}
