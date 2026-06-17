package com.poetics.player.service

import com.poetics.player.network.models.KioskConfig
import com.poetics.player.playback.PlaybackState
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

/**
 * Tests for HeartbeatService decision logic extracted into companion functions.
 * These run on the local JVM — no Android Service instantiation needed.
 *
 * Covers:
 *   - Gap #3: realtime_enabled heartbeat response triggers reconnect
 *   - Gap #4: screen off/on delegation (tested via the decision function)
 */
class HeartbeatLogicTest {

    // ── Gap #3: shouldReconnectRealtime ─────────────────────

    @Test
    fun `realtimeEnabled true and not active triggers reconnect`() {
        assertTrue(
            HeartbeatService.shouldReconnectRealtime(realtimeEnabled = true, realtimeActive = false, isDeviceInteractive = true)
        )
    }

    @Test
    fun `realtimeEnabled true but already active does NOT trigger reconnect`() {
        assertFalse(
            HeartbeatService.shouldReconnectRealtime(realtimeEnabled = true, realtimeActive = true, isDeviceInteractive = true)
        )
    }

    @Test
    fun `realtimeEnabled false does NOT trigger reconnect`() {
        assertFalse(
            HeartbeatService.shouldReconnectRealtime(realtimeEnabled = false, realtimeActive = false, isDeviceInteractive = true)
        )
    }

    @Test
    fun `realtimeEnabled null does NOT trigger reconnect`() {
        assertFalse(
            HeartbeatService.shouldReconnectRealtime(realtimeEnabled = null, realtimeActive = false, isDeviceInteractive = true)
        )
    }

    @Test
    fun `realtimeEnabled null with active connection does NOT trigger reconnect`() {
        assertFalse(
            HeartbeatService.shouldReconnectRealtime(realtimeEnabled = null, realtimeActive = true, isDeviceInteractive = true)
        )
    }

    @Test
    fun `non interactive device does NOT trigger reconnect`() {
        assertFalse(
            HeartbeatService.shouldReconnectRealtime(realtimeEnabled = true, realtimeActive = false, isDeviceInteractive = false)
        )
    }

    @Test
    fun `kiosk is prioritized on wake for complete enabled kiosk target`() {
        val kiosk = KioskConfig(
            enabled = true,
            experienceId = "experience-1",
            videoFileName = "experience.mp4",
        )

        assertTrue(HeartbeatService.shouldPrioritizeKiosk(isFirstAfterWake = true, kiosk = kiosk, lastAutoPlayedExperienceId = "experience-1"))
        assertFalse(HeartbeatService.shouldPrioritizeKiosk(isFirstAfterWake = true, kiosk = kiosk.copy(enabled = false), lastAutoPlayedExperienceId = null))
        assertFalse(HeartbeatService.shouldPrioritizeKiosk(isFirstAfterWake = true, kiosk = kiosk.copy(videoFileName = null), lastAutoPlayedExperienceId = null))
        assertFalse(HeartbeatService.shouldPrioritizeKiosk(isFirstAfterWake = true, kiosk = kiosk.copy(experienceId = null), lastAutoPlayedExperienceId = null))
    }

    @Test
    fun `kiosk is prioritized when target changes even without wake flag`() {
        val kiosk = KioskConfig(
            enabled = true,
            experienceId = "experience-2",
            videoFileName = "experience-2.mp4",
        )

        assertTrue(HeartbeatService.shouldPrioritizeKiosk(isFirstAfterWake = false, kiosk = kiosk, lastAutoPlayedExperienceId = "experience-1"))
        assertTrue(HeartbeatService.shouldPrioritizeKiosk(isFirstAfterWake = false, kiosk = kiosk, lastAutoPlayedExperienceId = null))
        assertFalse(HeartbeatService.shouldPrioritizeKiosk(isFirstAfterWake = false, kiosk = kiosk, lastAutoPlayedExperienceId = "experience-2"))
    }

    @Test
    fun `kiosk wake suppresses playback commands but allows non playback commands`() {
        assertTrue(HeartbeatService.shouldSuppressCommandForKioskWake("launch"))
        assertTrue(HeartbeatService.shouldSuppressCommandForKioskWake("stop"))
        assertTrue(HeartbeatService.shouldSuppressCommandForKioskWake("pause"))
        assertFalse(HeartbeatService.shouldSuppressCommandForKioskWake("set_volume"))
        assertFalse(HeartbeatService.shouldSuppressCommandForKioskWake("reboot"))
    }

    @Test
    fun `non interactive heartbeat does not stop immersive launch in progress`() {
        assertFalse(
            HeartbeatService.shouldStopPlaybackOnNonInteractive(
                isLaunchingImmersive = true,
                playbackState = PlaybackState.LOADING,
            )
        )
        assertFalse(
            HeartbeatService.shouldStopPlaybackOnNonInteractive(
                isLaunchingImmersive = false,
                playbackState = PlaybackState.LOADING,
            )
        )
        assertFalse(
            HeartbeatService.shouldStopPlaybackOnNonInteractive(
                isLaunchingImmersive = false,
                playbackState = PlaybackState.PLAYING,
                isImmersivePlaybackActive = true,
            )
        )
        assertFalse(
            HeartbeatService.shouldStopPlaybackOnNonInteractive(
                isLaunchingImmersive = false,
                playbackState = PlaybackState.PAUSED,
                isImmersivePlaybackActive = true,
            )
        )
        assertTrue(
            HeartbeatService.shouldStopPlaybackOnNonInteractive(
                isLaunchingImmersive = false,
                playbackState = PlaybackState.PLAYING,
                isImmersivePlaybackActive = false,
            )
        )
        assertTrue(
            HeartbeatService.shouldStopPlaybackOnNonInteractive(
                isLaunchingImmersive = false,
                playbackState = PlaybackState.IDLE,
            )
        )
    }
}
