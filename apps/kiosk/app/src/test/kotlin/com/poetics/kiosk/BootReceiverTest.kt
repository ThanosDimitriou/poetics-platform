package com.poetics.kiosk

import android.content.Context
import android.os.PowerManager
import com.poetics.kiosk.domain.KioskState
import io.mockk.every
import io.mockk.mockk
import io.mockk.verify
import io.mockk.verifyOrder
import org.junit.jupiter.api.Test

class BootReceiverTest {
    @Test
    fun `disarmed and missing-selection states do not wake or launch`() {
        val context = mockk<Context>(relaxed = true)
        val receiver = BootReceiver()
        listOf(KioskState(), KioskState(true), KioskState(true, " ")).forEach {
            receiver.launchIfArmed(context, it)
        }
        verify(exactly = 0) { context.startActivity(any()) }
        verify(exactly = 0) { context.getSystemService(Context.POWER_SERVICE) }
    }

    @Test
    fun `armed sleeping device wakes before launching`() {
        val context = mockk<Context>(relaxed = true)
        val power = mockk<PowerManager>()
        val wakeLock = mockk<PowerManager.WakeLock>(relaxed = true)
        every { context.getSystemService(Context.POWER_SERVICE) } returns power
        every { power.isInteractive } returns false
        every { power.newWakeLock(any(), any()) } returns wakeLock
        BootReceiver().launchIfArmed(context, KioskState(true, "label_180_LR.mp4"))
        verifyOrder {
            wakeLock.acquire(10_000L)
            wakeLock.release()
            context.startActivity(any())
        }
    }

    @Test
    fun `armed awake device launches without acquiring wake lock`() {
        val context = mockk<Context>(relaxed = true)
        val power = mockk<PowerManager>(relaxed = true)
        every { context.getSystemService(Context.POWER_SERVICE) } returns power
        every { power.isInteractive } returns true
        BootReceiver().launchIfArmed(context, KioskState(true, "label_360.mp4"))
        verify(exactly = 1) { context.startActivity(any()) }
        verify(exactly = 0) { power.newWakeLock(any(), any()) }
    }
}
