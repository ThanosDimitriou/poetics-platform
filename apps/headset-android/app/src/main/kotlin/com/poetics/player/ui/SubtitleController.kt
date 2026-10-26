package com.poetics.player.ui

import android.content.Context
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.util.Log
import android.view.Gravity
import android.view.View
import android.widget.TextView
import androidx.media3.common.Tracks
import androidx.media3.common.text.Cue
import com.poetics.player.playback.SidecarSubtitleAsset
import com.poetics.player.playback.SidecarSubtitleParser
import com.poetics.player.playback.SubtitleTrackSelector
import com.poetics.player.playback.TimedSubtitleCue
import java.io.File

/**
 * Manages the subtitle overlay panel: embedded ExoPlayer cue rendering
 * and sidecar SRT/VTT overlay with per-frame position updates.
 *
 * All methods must be called on the main thread.
 */
class SubtitleController {

    companion object {
        private const val TAG = "SubtitleController"
    }

    var subtitleTextView: TextView? = null
        private set
    var currentSubtitleText: String = ""
        private set
    var sidecarSubtitleCues: List<TimedSubtitleCue> = emptyList()
        private set
    var availableSidecars: List<SidecarSubtitleAsset> = emptyList()
    var activeSidecarSubtitleId: String? = null
        private set

    // ── View factory ────────────────────────────────────────

    fun createSubtitleView(context: Context): TextView {
        return TextView(context).apply {
            gravity = Gravity.CENTER
            textAlignment = View.TEXT_ALIGNMENT_CENTER
            setTextColor(Color.WHITE)
            setTypeface(typeface, Typeface.BOLD)
            textSize = UnifiedActivity.SUBTITLE_TEXT_SIZE_SP
            maxLines = 3
            setLineSpacing(0f, 1.12f)
            setPadding(
                VrGeometry.dp(context, 28),
                VrGeometry.dp(context, 14),
                VrGeometry.dp(context, 28),
                VrGeometry.dp(context, 18),
            )
            setShadowLayer(7f, 0f, 2f, Color.BLACK)
            background = GradientDrawable().apply {
                cornerRadius = VrGeometry.dp(context, 20).toFloat()
                setColor(Color.argb(UnifiedActivity.SUBTITLE_BACKGROUND_ALPHA, 0, 0, 0))
            }
            isAllCaps = false
            attachView(this)
        }
    }

    /** (Re)bind the overlay view — e.g. when the SDK recreates the panel — and restore current text. */
    fun attachView(view: TextView) {
        subtitleTextView = view
        applySubtitleText(view, currentSubtitleText)
    }

    // ── Cue updates ─────────────────────────────────────────

    fun updateSubtitleOverlay(cues: List<Cue>) {
        if (sidecarSubtitleCues.isNotEmpty()) return
        currentSubtitleText = cueText(cues)
        subtitleTextView?.let { applySubtitleText(it, currentSubtitleText) }
    }

    fun updateSidecarSubtitleOverlay(currentPositionMs: Long) {
        if (sidecarSubtitleCues.isEmpty()) return
        val text = sidecarSubtitleCues
            .asSequence()
            .filter { currentPositionMs in it.startMs until it.endMs }
            .joinToString("\n") { it.text }
        if (text != currentSubtitleText) {
            currentSubtitleText = text
            subtitleTextView?.let { applySubtitleText(it, text) }
        }
    }

    fun syncSelectedSidecarOverlay(tracks: Tracks) {
        val selectedSidecar = SubtitleTrackSelector.selectedSidecar(tracks, availableSidecars)
        if (selectedSidecar?.id == activeSidecarSubtitleId) return
        activeSidecarSubtitleId = selectedSidecar?.id
        sidecarSubtitleCues = selectedSidecar?.let { loadSidecarCues(it.file) } ?: emptyList()
        if (sidecarSubtitleCues.isEmpty()) clearSubtitleOverlay()
    }

    fun clearSubtitleOverlay() {
        currentSubtitleText = ""
        subtitleTextView?.let { applySubtitleText(it, "") }
    }

    fun resetForNewPlayback() {
        activeSidecarSubtitleId = null
        sidecarSubtitleCues = emptyList()
        availableSidecars = emptyList()
        clearSubtitleOverlay()
    }

    fun release() {
        subtitleTextView = null
    }

    // ── Private helpers ─────────────────────────────────────

    private fun loadSidecarCues(file: File): List<TimedSubtitleCue> {
        if (!file.exists()) return emptyList()
        return runCatching { SidecarSubtitleParser.parse(file) }
            .onSuccess { Log.i(TAG, "Loaded ${it.size} sidecar cues from ${file.name}") }
            .onFailure { Log.e(TAG, "Failed to load sidecar cues", it) }
            .getOrDefault(emptyList())
    }

    private fun applySubtitleText(view: TextView, text: String) {
        if (text.isBlank()) {
            view.text = ""
            view.visibility = View.GONE
        } else {
            view.text = text
            view.visibility = View.VISIBLE
        }
    }

    private fun cueText(cues: List<Cue>): String {
        return cues
            .asSequence()
            .mapNotNull { it.text?.toString()?.trim() }
            .filter { it.isNotEmpty() }
            .joinToString("\n")
    }
}
