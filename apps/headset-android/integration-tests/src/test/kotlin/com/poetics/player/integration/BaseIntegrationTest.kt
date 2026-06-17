package com.poetics.player.integration

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach

abstract class BaseIntegrationTest {
    protected lateinit var testScope: CoroutineScope
    protected lateinit var device: DeviceClient
    protected lateinit var dashboard: DashboardClient

    protected var isConfigured = false

    @BeforeEach
    fun baseSetup() = kotlinx.coroutines.runBlocking {
        // Fresh scope for every test — cancelled in teardown
        testScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

        if (!IntegrationConfig.hasRequiredCredentials()) {
            println("--- INTEGRATION TESTS NOT CONFIGURED: Missing email, password or anon key in .env ---")
            return@runBlocking
        }

        device = DeviceClient(testScope)
        dashboard = DashboardClient(testScope)

        // ── Load or create device session ─────────────────────
        val sessionLoaded = device.loadCachedSession()
        if (sessionLoaded && device.isSessionExpired()) {
            // Cached session exists but tokens are expired — try to refresh
            try {
                device.refreshSession()
                println("Session refreshed successfully from cached tokens.")
            } catch (e: Exception) {
                println("Token refresh failed (${e.message}). Clearing stale session and re-pairing...")
                device.clearCachedSession()
                // Fall through to the re-pair block below
            }
        }

        if (device.pairResponse == null) {
            // No valid session — need to pair from scratch
            val code = IntegrationConfig.pairCode
            if (code == null) {
                println("--- INTEGRATION TESTS SKIPPED: No cached session and POETICS_TEST_PAIR_CODE is not set in .env ---")
                return@runBlocking
            }
            try {
                println("Pairing device with code: $code")
                device.pair(code)
            } catch (e: Exception) {
                println("--- INTEGRATION TESTS FAILED: Pairing failed with code $code: ${e.message} ---")
                println("    If this code was already used, generate a new one in the Dashboard and update .env")
                return@runBlocking
            }
        }

        try {
            dashboard.login()
        } catch (e: Exception) {
            println("--- INTEGRATION TESTS FAILED: Dashboard login failed: ${e.message} ---")
            return@runBlocking
        }

        isConfigured = true
    }

    @AfterEach
    fun baseTeardown() = kotlinx.coroutines.runBlocking {
        if (::device.isInitialized) {
            try {
                device.leave()
            } catch (e: Exception) {
                // Ignore
            }
            device.close()
        }
        if (::dashboard.isInitialized) {
            try {
                dashboard.leave()
            } catch (e: Exception) {
                // Ignore
            }
            dashboard.close()
        }
        if (::testScope.isInitialized) {
            testScope.cancel()
        }
    }
}
