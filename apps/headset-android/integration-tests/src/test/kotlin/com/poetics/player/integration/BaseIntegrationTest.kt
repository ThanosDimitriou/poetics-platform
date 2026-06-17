package com.poetics.player.integration

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.BeforeEach

abstract class BaseIntegrationTest {
    protected val testScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    protected lateinit var device: DeviceClient
    protected lateinit var dashboard: DashboardClient

    protected var isConfigured = false

    @BeforeEach
    fun baseSetup() = kotlinx.coroutines.runBlocking {
        if (!IntegrationConfig.hasRequiredCredentials()) {
            println("--- INTEGRATION TESTS NOT CONFIGURATED: Missing email, password or anon key in .env ---")
            return@runBlocking
        }

        device = DeviceClient(testScope)
        dashboard = DashboardClient(testScope)

        val sessionLoaded = device.loadCachedSession()
        if (!sessionLoaded) {
            val code = IntegrationConfig.pairCode
            if (code == null) {
                println("--- INTEGRATION TESTS SKIPPED: No cached session found and POETICS_TEST_PAIR_CODE is not set in .env ---")
                return@runBlocking
            }
            try {
                println("No cached session found. Attempting to pair device with code: $code")
                device.pair(code)
            } catch (e: Exception) {
                println("--- INTEGRATION TESTS FAILED: Pairing failed with code $code: ${e.message} ---")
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
        testScope.cancel()
    }
}
