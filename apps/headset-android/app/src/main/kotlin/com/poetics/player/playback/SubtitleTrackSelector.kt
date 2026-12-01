package com.poetics.player.playback

import androidx.media3.common.C
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import com.poetics.player.network.models.SubtitlePreferences

object SubtitleTrackSelector {

    fun apply(player: Player, preferences: SubtitlePreferences) {
        apply(player, preferences, player.currentTracks)
    }

    fun apply(player: Player, preferences: SubtitlePreferences, tracks: Tracks) {
        val builder = player.trackSelectionParameters.buildUpon()

        if (!preferences.enabled) {
            builder
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .setPreferredTextLanguage(null)
                .setSelectUndeterminedTextLanguage(false)
                .setIgnoredTextSelectionFlags(0)
        } else {
            val requestedLanguage = preferences.normalizedLanguage()
            val hasExactLanguage = requestedLanguage != null && availableTextLanguages(tracks)
                .any { matchesRequestedLanguage(it, requestedLanguage) }

            builder
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, false)
                .setPreferredTextLanguage(if (hasExactLanguage) requestedLanguage else null)
                .setSelectUndeterminedTextLanguage(!hasExactLanguage)
                .setIgnoredTextSelectionFlags(0)
        }

        val updated = builder.build()
        if (updated != player.trackSelectionParameters) {
            player.trackSelectionParameters = updated
        }
    }

    fun selectedSidecar(tracks: Tracks, sidecars: List<SidecarSubtitleAsset>): SidecarSubtitleAsset? {
        if (sidecars.isEmpty()) return null

        val selectedLabels = mutableSetOf<String>()
        for (group in tracks.groups) {
            if (group.type != C.TRACK_TYPE_TEXT) continue
            for (index in 0 until group.length) {
                if (!group.isTrackSelected(index)) continue
                group.mediaTrackGroup.getFormat(index).label?.let(selectedLabels::add)
            }
        }

        return sidecars.firstOrNull { it.id in selectedLabels }
    }

    private fun availableTextLanguages(tracks: Tracks): List<String?> {
        val languages = mutableListOf<String?>()
        for (group in tracks.groups) {
            if (group.type != C.TRACK_TYPE_TEXT) continue
            for (index in 0 until group.length) {
                languages += group.mediaTrackGroup.getFormat(index).language
            }
        }
        return languages
    }

    private fun matchesRequestedLanguage(candidate: String?, requested: String): Boolean {
        val normalizedCandidate = normalizeLanguageTag(candidate) ?: return false
        val requestedBase = requested.substringBefore('-')
        val candidateBase = normalizedCandidate.substringBefore('-')
        return normalizedCandidate == requested || candidateBase == requestedBase
    }

    private fun normalizeLanguageTag(value: String?): String? {
        return value
            ?.trim()
            ?.replace('_', '-')
            ?.lowercase()
            ?.takeUnless { it.isBlank() || it == "und" }
    }
}