package com.poetics.player.integration

import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertThrows
import org.junit.jupiter.api.Test

class IntegrationConfigTest {
    @Test
    fun `only loopback backends are accepted`() {
        for (url in listOf("http://127.0.0.1:54321", "http://localhost:54321", "http://[::1]:54321")) {
            assertEquals(url, IntegrationConfig.requireLoopbackUrl("$url/"))
        }
    }

    @Test
    fun `remote and misleading backend URLs are rejected before any network request`() {
        for (url in listOf(
            "https://dwgifesmojknuwjgdxgc.supabase.co",
            "https://localhost.example.com",
            "http://127.0.0.1@example.com",
            "http://example.com@127.0.0.1",
            "http://127.0.0.1/remote-path",
            "http://127.0.0.1?host=example.com",
            "file:///127.0.0.1",
        )) {
            assertThrows(IllegalArgumentException::class.java) { IntegrationConfig.requireLoopbackUrl(url) }
        }
    }
}
