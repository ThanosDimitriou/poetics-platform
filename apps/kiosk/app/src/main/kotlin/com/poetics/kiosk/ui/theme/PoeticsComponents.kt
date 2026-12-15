package com.poetics.kiosk.ui.theme

import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.poetics.kiosk.R

/** The Poetics Kiosk logo (POETICS wordmark + KIOSK), painted in ink. */
@Composable
fun PoeticsWordmark(modifier: Modifier = Modifier, height: Dp = 20.dp) {
    Image(
        painter = painterResource(id = R.drawable.poetics_kiosk_logo),
        contentDescription = "Poetics Kiosk",
        colorFilter = ColorFilter.tint(PoeticsColors.Ink),
        contentScale = ContentScale.Fit,
        modifier = modifier.height(height),
    )
}

/** The logo with the app version left-aligned beneath it, so staff can tell which build a headset runs. */
@Composable
fun PoeticsWordmarkWithVersion(modifier: Modifier = Modifier, height: Dp = 20.dp) {
    Column(modifier = modifier, horizontalAlignment = Alignment.Start) {
        PoeticsWordmark(height = height)
        Spacer(modifier = Modifier.height(PoeticsSpace.s4))
        Text(
            text = "v${com.poetics.kiosk.BuildConfig.VERSION_NAME}",
            style = PoeticsType.Caption,
            color = PoeticsColors.InkSoft,
        )
    }
}

/** Overline: caption size, ink-soft, sentence case. */
@Composable
fun Overline(text: String, modifier: Modifier = Modifier) {
    Text(text = text, style = PoeticsType.Caption, color = PoeticsColors.InkSoft, modifier = modifier)
}

/** 1px shade hairline. Space and hairlines separate; never boxes. */
@Composable
fun Hairline(modifier: Modifier = Modifier) {
    HorizontalDivider(modifier = modifier, thickness = PoeticsSpace.Hairline, color = PoeticsColors.Shade)
}

/** Small outlined pill for facts about a file (360°, flat, CC). Not pressable, so never blue. */
@Composable
fun Tag(text: String, modifier: Modifier = Modifier) {
    Text(
        text = text,
        style = PoeticsType.Caption,
        color = PoeticsColors.InkSoft,
        modifier = modifier
            .border(PoeticsSpace.Hairline, PoeticsColors.Shade, PoeticsShapes.Pill)
            .padding(horizontal = 10.dp, vertical = 2.dp),
    )
}

/** Ink dot for a live/armed state: filled when on, a shade ring when off. */
@Composable
fun StateDot(on: Boolean, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .size(10.dp)
            .clip(PoeticsShapes.Pill)
            .then(
                if (on) Modifier.background(PoeticsColors.Ink)
                else Modifier.border(PoeticsSpace.Hairline, PoeticsColors.InkSoft, PoeticsShapes.Pill)
            ),
    )
}

enum class PoeticsButtonKind {
    /** Lens fill: the one action on a screen. */
    Primary,
    /** Lens outline: every other button. */
    Secondary,
}

/** Pill button. Lens blue, because it can be pressed. */
@Composable
fun PoeticsButton(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    kind: PoeticsButtonKind = PoeticsButtonKind.Secondary,
    enabled: Boolean = true,
    height: Dp = 56.dp,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    val lens = if (pressed) PoeticsColors.LensDeep else PoeticsColors.Lens

    val base = modifier
        .defaultMinSize(minHeight = height)
        .height(height)
        .clip(PoeticsShapes.Pill)

    val styled = when {
        !enabled -> base.border(PoeticsSpace.Hairline, PoeticsColors.Shade, PoeticsShapes.Pill)
        kind == PoeticsButtonKind.Primary -> base.background(lens)
        else -> base.border(PoeticsSpace.Hairline, lens, PoeticsShapes.Pill)
    }
    val textColor = when {
        !enabled -> PoeticsColors.InkSoft
        kind == PoeticsButtonKind.Primary -> PoeticsColors.Paper
        else -> lens
    }

    Box(
        modifier = styled
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .padding(horizontal = PoeticsSpace.s32),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            style = PoeticsType.BodyL.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium),
            color = textColor,
            textAlign = TextAlign.Center,
            maxLines = 1,
        )
    }
}

/** Text link in lens. For quiet actions (close, cancel, clear). */
@Composable
fun PoeticsLink(
    text: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
) {
    val interaction = remember { MutableInteractionSource() }
    val pressed by interaction.collectIsPressedAsState()
    Box(
        modifier = modifier
            .defaultMinSize(minHeight = PoeticsSpace.Target)
            .clip(PoeticsShapes.Pill)
            .clickable(
                interactionSource = interaction,
                indication = null,
                enabled = enabled,
                role = Role.Button,
                onClick = onClick,
            )
            .padding(horizontal = PoeticsSpace.s12),
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = text,
            style = PoeticsType.Body.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium),
            color = when {
                !enabled -> PoeticsColors.InkSoft
                pressed -> PoeticsColors.LensDeep
                else -> PoeticsColors.Lens
            },
        )
    }
}

/**
 * Segmented choice (tabs, week window). The selected option is ink on
 * paper-deep; the others are pressable, so they read in lens.
 */
@Composable
fun <T> Segmented(
    options: List<T>,
    selected: T,
    label: (T) -> String,
    onSelect: (T) -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier
            .border(PoeticsSpace.Hairline, PoeticsColors.Shade, PoeticsShapes.Pill)
            .padding(PoeticsSpace.s4),
        horizontalArrangement = Arrangement.spacedBy(PoeticsSpace.s4),
    ) {
        options.forEach { option ->
            val isSelected = option == selected
            Box(
                modifier = Modifier
                    .defaultMinSize(minHeight = 40.dp)
                    .clip(PoeticsShapes.Pill)
                    .background(if (isSelected) PoeticsColors.PaperDeep else PoeticsColors.Transparent)
                    .clickable(enabled = !isSelected, role = Role.Tab) { onSelect(option) }
                    .padding(horizontal = PoeticsSpace.s16),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    text = label(option),
                    style = PoeticsType.Body.copy(fontWeight = androidx.compose.ui.text.font.FontWeight.Medium),
                    color = if (isSelected) PoeticsColors.Ink else PoeticsColors.Lens,
                )
            }
        }
    }
}
