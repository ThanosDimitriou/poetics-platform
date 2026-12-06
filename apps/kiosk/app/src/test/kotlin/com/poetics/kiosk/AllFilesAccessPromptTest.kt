package com.poetics.kiosk

import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class AllFilesAccessPromptTest {

    @Test
    fun `asks on every fresh start without access`() =
        assertTrue(AllFilesAccessPrompt.shouldAsk(hasAccess = false, isFreshStart = true, isBootAutoPlay = false))

    @Test
    fun `stops asking once access is granted`() =
        assertFalse(AllFilesAccessPrompt.shouldAsk(hasAccess = true, isFreshStart = true, isBootAutoPlay = false))

    @Test
    fun `does not ask again on a recreate`() =
        assertFalse(AllFilesAccessPrompt.shouldAsk(hasAccess = false, isFreshStart = false, isBootAutoPlay = false))

    @Test
    fun `does not ask during boot auto-play`() =
        assertFalse(AllFilesAccessPrompt.shouldAsk(hasAccess = false, isFreshStart = true, isBootAutoPlay = true))
}
