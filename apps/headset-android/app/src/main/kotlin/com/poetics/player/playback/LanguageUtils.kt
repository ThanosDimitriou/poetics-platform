package com.poetics.player.playback

/**
 * Shared language-tag normalization used by subtitle resolution,
 * track selection, and the dashboard subtitle preferences.
 *
 * Normalizes: trim → replace underscores with hyphens → lowercase.
 * Returns null if the result is blank or matches any of the [ignoreValues].
 */
object LanguageUtils {

    /**
     * @param value     Raw language tag (e.g. "en_US", " auto ", "und")
     * @param ignoreValues  Values that should be treated as "no language" (default: "auto")
     */
    fun normalize(value: String?, vararg ignoreValues: String = arrayOf("auto")): String? {
        return value
            ?.trim()
            ?.replace('_', '-')
            ?.lowercase()
            ?.takeUnless { tag ->
                tag.isBlank() || ignoreValues.any { it.equals(tag, ignoreCase = true) }
            }
    }
}
