package com.poetics.player.ui

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class PairingCodeTest {
    @Test
    fun `uppercase hexadecimal dashboard code can be typed or pasted`() {
        assertEquals("AB12CD34", PairingCode.normalizeInput("ab12 cd34"))
        assertTrue(PairingCode.isValid("AB12CD34"))
        assertTrue(PairingCode.isValid("01234567"))
    }

    @Test
    fun `legacy or malformed codes cannot be submitted`() {
        for (code in listOf("123456", "AB12CD3", "AB12CD345", "GH12CD34", "AB12 CD34", "")) {
            assertFalse(PairingCode.isValid(code), code)
        }
    }
}
