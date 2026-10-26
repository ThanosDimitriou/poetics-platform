package com.poetics.player.playback

import java.util.Locale

/**
 * Shared language-tag helpers used by subtitle resolution, track selection,
 * the dashboard subtitle preferences, and the VR subtitle UI.
 *
 * Normalization: trim → replace underscores with hyphens → lowercase.
 * A normalized tag is dropped (null) when it is blank or matches one of the
 * caller-supplied ignore values (defaults to the dashboard's "auto" sentinel).
 */
object LanguageUtils {

    /** Sentinel the dashboard sends when no explicit language is requested. */
    const val AUTO = "auto"

    /** ISO 639-2 "undetermined" tag reported by containers without a language. */
    const val UNDETERMINED = "und"

    /**
     * @param value        Raw language tag (e.g. "en_US", " auto ", "und")
     * @param ignoreValues Values treated as "no language" (compared case-insensitively
     *                     against the normalized tag). Defaults to [AUTO].
     */
    fun normalize(value: String?, vararg ignoreValues: String = arrayOf(AUTO)): String? {
        return value
            ?.trim()
            ?.replace('_', '-')
            ?.lowercase(Locale.ROOT)
            ?.takeUnless { tag ->
                tag.isBlank() || ignoreValues.any { it.equals(tag, ignoreCase = true) }
            }
    }

    /**
     * Primary language subtag of a normalized or raw tag ("en-us" → "en").
     * Returns null when the tag normalizes to nothing.
     */
    fun baseLanguage(value: String?, vararg ignoreValues: String = arrayOf(AUTO)): String? {
        return normalize(value, *ignoreValues)?.substringBefore('-')?.takeIf { it.isNotBlank() }
    }

    /**
     * True when [candidate] satisfies a [requested] language: either the normalized
     * tags are identical or they share the same primary subtag ("en-gb" matches "en-us").
     * Undetermined ("und"), blank, or "auto" candidates never match.
     */
    fun matches(candidate: String?, requested: String?): Boolean {
        val normalizedRequested = normalize(requested) ?: return false
        val normalizedCandidate = normalize(candidate, AUTO, UNDETERMINED) ?: return false
        if (normalizedCandidate == normalizedRequested) return true
        return normalizedCandidate.substringBefore('-') == normalizedRequested.substringBefore('-')
    }

    /**
     * Picks the best match for [requested] from [available]: exact normalized match first,
     * then the first candidate sharing the primary subtag, otherwise null.
     */
    fun bestMatch(requested: String?, available: Iterable<String?>): String? {
        val normalizedRequested = normalize(requested) ?: return null
        val candidates = available.filter { normalize(it, AUTO, UNDETERMINED) != null }
        candidates.firstOrNull { normalize(it) == normalizedRequested }?.let { return it }
        return candidates.firstOrNull { matches(it, normalizedRequested) }
    }

    /**
     * Human readable name for a language tag, suitable for the VR admin/subtitle UI.
     * Falls back to the upper-cased tag when the JVM has no display name for it,
     * and to [fallback] when the tag normalizes to nothing.
     */
    fun displayName(value: String?, fallback: String = "Auto"): String {
        val normalized = normalize(value, AUTO, UNDETERMINED) ?: return fallback
        val locale = Locale.forLanguageTag(normalized)
        val name = locale.getDisplayName(Locale.ENGLISH).trim()
        if (name.isEmpty() || name.equals(normalized, ignoreCase = true) || locale.language.isEmpty()) {
            return normalized.uppercase(Locale.ROOT)
        }
        return name
    }
}
