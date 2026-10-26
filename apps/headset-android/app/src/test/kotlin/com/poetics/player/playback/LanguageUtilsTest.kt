package com.poetics.player.playback

import com.poetics.player.network.models.SubtitlePreferences
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class LanguageUtilsTest {

    // ── normalize ───────────────────────────────────────────

    @Test
    fun `normalize trims, lowercases and converts underscores to hyphens`() {
        assertEquals("en-us", LanguageUtils.normalize("en_US"))
        assertEquals("en-us", LanguageUtils.normalize("  EN-us  "))
        assertEquals("pt-br", LanguageUtils.normalize("\tpt_BR\n"))
        assertEquals("zh-hant-tw", LanguageUtils.normalize("zh_Hant_TW"))
    }

    @Test
    fun `normalize returns null for null, blank and whitespace-only input`() {
        assertNull(LanguageUtils.normalize(null))
        assertNull(LanguageUtils.normalize(""))
        assertNull(LanguageUtils.normalize("   "))
        assertNull(LanguageUtils.normalize("\t\n"))
    }

    @Test
    fun `normalize drops the dashboard auto sentinel case-insensitively by default`() {
        assertNull(LanguageUtils.normalize("auto"))
        assertNull(LanguageUtils.normalize("AUTO"))
        assertNull(LanguageUtils.normalize(" Auto "))
    }

    @Test
    fun `normalize keeps und unless the caller ignores it`() {
        assertEquals("und", LanguageUtils.normalize("und"))
        assertNull(LanguageUtils.normalize("und", LanguageUtils.UNDETERMINED))
        assertNull(LanguageUtils.normalize("UND", LanguageUtils.AUTO, LanguageUtils.UNDETERMINED))
    }

    @Test
    fun `explicit ignore list replaces the default so auto survives when only und is ignored`() {
        // SubtitleTrackSelector semantics: only "und" is treated as missing.
        assertEquals("auto", LanguageUtils.normalize("auto", LanguageUtils.UNDETERMINED))
    }

    @Test
    fun `normalize with an empty ignore list keeps every non-blank tag`() {
        assertEquals("auto", LanguageUtils.normalize("auto", *emptyArray<String>()))
        assertEquals("und", LanguageUtils.normalize("und", *emptyArray<String>()))
    }

    @Test
    fun `normalize preserves single-letter and numeric-region tags`() {
        assertEquals("a", LanguageUtils.normalize("A"))
        assertEquals("es-419", LanguageUtils.normalize("es_419"))
    }

    // ── baseLanguage ────────────────────────────────────────

    @Test
    fun `baseLanguage returns the primary subtag`() {
        assertEquals("en", LanguageUtils.baseLanguage("en-US"))
        assertEquals("en", LanguageUtils.baseLanguage("EN_gb"))
        assertEquals("fr", LanguageUtils.baseLanguage("fr"))
    }

    @Test
    fun `baseLanguage returns null for ignored or blank tags`() {
        assertNull(LanguageUtils.baseLanguage("auto"))
        assertNull(LanguageUtils.baseLanguage(""))
        assertNull(LanguageUtils.baseLanguage(null))
        assertNull(LanguageUtils.baseLanguage("-us"))
    }

    // ── matches ─────────────────────────────────────────────

    @Test
    fun `matches accepts exact tags regardless of case and separator`() {
        assertTrue(LanguageUtils.matches("en-US", "en_us"))
        assertTrue(LanguageUtils.matches("EN", "en"))
    }

    @Test
    fun `matches accepts regional variants sharing a primary subtag`() {
        assertTrue(LanguageUtils.matches("en-GB", "en-US"))
        assertTrue(LanguageUtils.matches("en", "en-US"))
        assertTrue(LanguageUtils.matches("pt-BR", "pt"))
    }

    @Test
    fun `matches rejects different languages`() {
        assertFalse(LanguageUtils.matches("de", "en"))
        assertFalse(LanguageUtils.matches("es-419", "pt-BR"))
    }

    @Test
    fun `matches rejects undetermined, auto, blank and null on either side`() {
        assertFalse(LanguageUtils.matches("und", "en"))
        assertFalse(LanguageUtils.matches("en", "und"))
        assertFalse(LanguageUtils.matches("auto", "en"))
        assertFalse(LanguageUtils.matches("en", "auto"))
        assertFalse(LanguageUtils.matches(null, "en"))
        assertFalse(LanguageUtils.matches("en", null))
        assertFalse(LanguageUtils.matches("", ""))
    }

    // ── bestMatch ───────────────────────────────────────────

    @Test
    fun `bestMatch prefers an exact tag over a regional sibling`() {
        val available = listOf("en-GB", "en-US", "fr")
        assertEquals("en-US", LanguageUtils.bestMatch("en_us", available))
        assertEquals("en-GB", LanguageUtils.bestMatch("EN-gb", available))
    }

    @Test
    fun `bestMatch falls back to the first regional sibling in order`() {
        assertEquals("en-GB", LanguageUtils.bestMatch("en", listOf("fr", "en-GB", "en-US")))
        assertEquals("pt-BR", LanguageUtils.bestMatch("pt-PT", listOf("es", "pt-BR")))
    }

    @Test
    fun `bestMatch returns null when nothing matches or the request is auto`() {
        assertNull(LanguageUtils.bestMatch("de", listOf("en", "fr")))
        assertNull(LanguageUtils.bestMatch("auto", listOf("en", "fr")))
        assertNull(LanguageUtils.bestMatch("en", emptyList()))
        assertNull(LanguageUtils.bestMatch("en", listOf(null, "und", "")))
    }

    @Test
    fun `bestMatch skips null and undetermined candidates but keeps later real ones`() {
        assertEquals("en", LanguageUtils.bestMatch("en", listOf(null, "und", "en")))
    }

    // ── displayName ─────────────────────────────────────────

    @Test
    fun `displayName renders well-known languages in English`() {
        assertEquals("English", LanguageUtils.displayName("en"))
        assertEquals("French", LanguageUtils.displayName("FR"))
        assertEquals("English (United States)", LanguageUtils.displayName("en_US"))
    }

    @Test
    fun `displayName falls back to the upper-cased tag for unknown codes`() {
        assertEquals("XQ", LanguageUtils.displayName("xq"))
    }

    @Test
    fun `displayName uses the fallback for auto, und, blank and null`() {
        assertEquals("Auto", LanguageUtils.displayName("auto"))
        assertEquals("Auto", LanguageUtils.displayName("und"))
        assertEquals("Auto", LanguageUtils.displayName(""))
        assertEquals("Auto", LanguageUtils.displayName(null))
        assertEquals("None", LanguageUtils.displayName(null, fallback = "None"))
    }

    // ── Integration with existing call sites ────────────────

    @Test
    fun `SubtitlePreferences normalizedLanguage delegates to LanguageUtils`() {
        assertEquals("en-us", SubtitlePreferences(enabled = true, language = "en_US").normalizedLanguage())
        assertNull(SubtitlePreferences(enabled = true, language = "auto").normalizedLanguage())
        assertNull(SubtitlePreferences(enabled = true, language = null).normalizedLanguage())
    }
}
