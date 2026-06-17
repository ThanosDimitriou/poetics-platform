package com.poetics.player.ui

import com.poetics.player.playback.PlaybackState

object SpatialLobbyState {
    const val spatialLobbyEnabled: Boolean = true

    @Volatile
    var idleLobbyLaunchInProgress: Boolean = false
        private set

    @Volatile
    var idleLobbyActive: Boolean = false
        private set

    fun shouldLaunchIdleLobby(
        isPaired: Boolean,
        adminVisible: Boolean,
        playbackState: PlaybackState,
    ): Boolean {
        return launchBlockReason(isPaired, adminVisible, playbackState) == null
    }

    fun launchBlockReason(
        isPaired: Boolean,
        adminVisible: Boolean,
        playbackState: PlaybackState,
    ): String? {
        return when {
            !spatialLobbyEnabled -> "feature_disabled"
            !isPaired -> "not_paired"
            adminVisible -> "admin_visible"
            playbackState != PlaybackState.IDLE -> "playback_${playbackState.name.lowercase()}"
            idleLobbyLaunchInProgress -> "launch_in_progress"
            idleLobbyActive -> "lobby_active"
            else -> null
        }
    }

    fun markLaunchStarted() {
        idleLobbyLaunchInProgress = true
    }

    fun markActive() {
        idleLobbyLaunchInProgress = false
        idleLobbyActive = true
    }

    fun markFinished() {
        idleLobbyLaunchInProgress = false
        idleLobbyActive = false
    }

    fun markFailed() {
        idleLobbyLaunchInProgress = false
        idleLobbyActive = false
    }

    internal fun resetForTests() {
        idleLobbyLaunchInProgress = false
        idleLobbyActive = false
    }
}