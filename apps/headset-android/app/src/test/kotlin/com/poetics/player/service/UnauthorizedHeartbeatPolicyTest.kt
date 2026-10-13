package com.poetics.player.service

import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

class UnauthorizedHeartbeatPolicyTest {
    @Test
    fun `only three consecutive unauthorized polling responses require re-pair`() {
        val policy = UnauthorizedHeartbeatPolicy()
        assertFalse(policy.recordUnauthorized())
        assertFalse(policy.recordUnauthorized())
        assertTrue(policy.recordUnauthorized())
    }

    @Test
    fun `successful heartbeat resets rejection history and preserves pairing through gateway glitches`() {
        val policy = UnauthorizedHeartbeatPolicy()
        repeat(5) {
            assertFalse(policy.recordUnauthorized())
            assertFalse(policy.recordUnauthorized())
            policy.recordSuccess()
        }
        assertFalse(policy.recordUnauthorized())
        assertFalse(policy.recordUnauthorized())
        assertTrue(policy.recordUnauthorized())
    }
}
