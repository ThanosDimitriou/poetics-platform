package com.poetics.kiosk.domain

import io.mockk.coVerify
import io.mockk.verifyOrder
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/**
 * Tests for [KioskManager] — arm/disarm logic and lock-task policy.
 *
 * Uses MockK for Android dependencies (Context).
 */
class KioskManagerTest {

    // Mock the state store to control arm/disarm behavior
    private lateinit var mockStateStore: com.poetics.kiosk.data.KioskStateStore

    @BeforeEach
    fun setUp() {
        mockStateStore = mockk(relaxed = true)
    }

    @Test
    fun `arm sets state via store`() = runTest {
        // We need a real-ish test. The KioskManager delegates to KioskStateStore.
        // Since we mock the store, we verify the delegation.

        val mockContext = mockk<android.content.Context>(relaxed = true)
        every { mockContext.packageName } returns "com.poetics.kiosk"

        // Mock DevicePolicyManager to return null (not device owner)
        every {
            mockContext.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE)
        } returns null

        val manager = KioskManager(mockContext, mockStateStore)

        manager.arm("test.mp4", enableSubtitles = true)

        coVerify { mockStateStore.arm("test.mp4", true, false) }
    }

    @Test
    fun `disarm clears state via store`() = runTest {
        val mockContext = mockk<android.content.Context>(relaxed = true)
        every { mockContext.packageName } returns "com.poetics.kiosk"
        every {
            mockContext.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE)
        } returns null

        val manager = KioskManager(mockContext, mockStateStore)

        manager.disarm()

        coVerify { mockStateStore.disarm() }
    }

    @Test
    fun `isDeviceOwner returns false when DPM is null`() {
        val mockContext = mockk<android.content.Context>(relaxed = true)
        every { mockContext.packageName } returns "com.poetics.kiosk"
        every {
            mockContext.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE)
        } returns null

        val manager = KioskManager(mockContext, mockStateStore)

        assertFalse(manager.isDeviceOwner)
        assertFalse(manager.isAdminActive)
    }

    @Test
    fun `setSubtitlesEnabled delegates to store`() = runTest {
        val mockContext = mockk<android.content.Context>(relaxed = true)
        every { mockContext.packageName } returns "com.poetics.kiosk"
        every {
            mockContext.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE)
        } returns null

        val manager = KioskManager(mockContext, mockStateStore)

        manager.setSubtitlesEnabled(true)

        coVerify { mockStateStore.setSubtitlesEnabled(true) }
    }

    @Test
    fun `clearSelection delegates to store`() = runTest {
        val mockContext = mockk<android.content.Context>(relaxed = true)
        every { mockContext.packageName } returns "com.poetics.kiosk"
        every {
            mockContext.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE)
        } returns null

        val manager = KioskManager(mockContext, mockStateStore)

        manager.clearSelection()

        coVerify { mockStateStore.clearSelection() }
    }

    @Test
    fun `enterLockTask does nothing when not device owner`() {
        // This is the partial mode rule: if not device-owner,
        // never trigger screen-pinning prompts.

        val mockContext = mockk<android.content.Context>(relaxed = true)
        every { mockContext.packageName } returns "com.poetics.kiosk"
        every {
            mockContext.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE)
        } returns null

        val mockActivity = mockk<android.app.Activity>(relaxed = true)

        val manager = KioskManager(mockContext, mockStateStore)

        // Should not throw, should not start lock task
        manager.enterLockTask(mockActivity)

        verify(exactly = 0) { mockActivity.startLockTask() }
    }

    @Test
    fun `exitLockTask calls stopLockTask`() {
        val mockContext = mockk<android.content.Context>(relaxed = true)
        every { mockContext.packageName } returns "com.poetics.kiosk"
        every {
            mockContext.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE)
        } returns null

        val mockActivity = mockk<android.app.Activity>(relaxed = true)

        val manager = KioskManager(mockContext, mockStateStore)

        manager.exitLockTask(mockActivity)

        verify { mockActivity.stopLockTask() }
    }

    @Test
    fun `device owner allowlists its own package before entering lock task`() {
        val context = mockk<android.content.Context>(relaxed = true)
        val dpm = mockk<android.app.admin.DevicePolicyManager>(relaxed = true)
        val activity = mockk<android.app.Activity>(relaxed = true)
        every { context.packageName } returns "com.poetics.kiosk.localsmoke"
        every { context.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE) } returns dpm
        every { dpm.isDeviceOwnerApp("com.poetics.kiosk.localsmoke") } returns true
        KioskManager(context, mockStateStore).enterLockTask(activity)
        verifyOrder {
            dpm.setLockTaskPackages(any(), arrayOf("com.poetics.kiosk.localsmoke"))
            activity.startLockTask()
        }
    }

    @Test
    fun `device policy rejection does not enter lock task or throw`() {
        val context = mockk<android.content.Context>(relaxed = true)
        val dpm = mockk<android.app.admin.DevicePolicyManager>(relaxed = true)
        val activity = mockk<android.app.Activity>(relaxed = true)
        every { context.packageName } returns "com.poetics.kiosk.localsmoke"
        every { context.getSystemService(android.content.Context.DEVICE_POLICY_SERVICE) } returns dpm
        every { dpm.isDeviceOwnerApp(any()) } returns true
        every { dpm.setLockTaskPackages(any(), any()) } throws SecurityException("Fixture policy rejection")
        KioskManager(context, mockStateStore).enterLockTask(activity)
        verify(exactly = 0) { activity.startLockTask() }
    }
}
