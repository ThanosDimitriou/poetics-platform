package com.poetics.player.ui

import com.poetics.player.playback.PlaybackState
import org.junit.jupiter.api.AfterEach
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.Test

class SpatialLobbyStateTest {

    @AfterEach
    fun tearDown() {
        SpatialLobbyState.resetForTests()
    }

    @Test
    fun `paired idle can launch lobby`() {
        assertTrue(
            SpatialLobbyState.shouldLaunchIdleLobby(
                isPaired = true,
                adminVisible = false,
                playbackState = PlaybackState.IDLE,
            )
        )
    }

    @Test
    fun `admin and playback suppress lobby launch`() {
        assertFalse(
            SpatialLobbyState.shouldLaunchIdleLobby(
                isPaired = true,
                adminVisible = true,
                playbackState = PlaybackState.IDLE,
            )
        )
        assertFalse(
            SpatialLobbyState.shouldLaunchIdleLobby(
                isPaired = true,
                adminVisible = false,
                playbackState = PlaybackState.LOADING,
            )
        )
        assertFalse(
            SpatialLobbyState.shouldLaunchIdleLobby(
                isPaired = false,
                adminVisible = false,
                playbackState = PlaybackState.IDLE,
            )
        )
    }

    @Test
    fun `launch and active flags prevent duplicate lobby launch`() {
        SpatialLobbyState.markLaunchStarted()
        assertTrue(SpatialLobbyState.idleLobbyLaunchInProgress)
        assertFalse(SpatialLobbyState.shouldLaunchIdleLobby(true, false, PlaybackState.IDLE))

        SpatialLobbyState.markActive()
        assertFalse(SpatialLobbyState.idleLobbyLaunchInProgress)
        assertTrue(SpatialLobbyState.idleLobbyActive)
        assertFalse(SpatialLobbyState.shouldLaunchIdleLobby(true, false, PlaybackState.IDLE))

        SpatialLobbyState.markFinished()
        assertFalse(SpatialLobbyState.idleLobbyActive)
        assertTrue(SpatialLobbyState.shouldLaunchIdleLobby(true, false, PlaybackState.IDLE))
    }

    @Test
    fun `failed lobby stays on fallback`() {
        SpatialLobbyState.markLaunchStarted()
        SpatialLobbyState.markFailed()

        assertFalse(SpatialLobbyState.idleLobbyLaunchInProgress)
        assertFalse(SpatialLobbyState.idleLobbyActive)
        assertTrue(SpatialLobbyState.shouldLaunchIdleLobby(true, false, PlaybackState.IDLE))
    }

    @Test
    fun `launch block reason explains suppression`() {
        assertFalse(SpatialLobbyState.shouldLaunchIdleLobby(false, false, PlaybackState.IDLE))
        assertTrue(
            SpatialLobbyState.launchBlockReason(false, false, PlaybackState.IDLE) == "not_paired"
        )
    }
}