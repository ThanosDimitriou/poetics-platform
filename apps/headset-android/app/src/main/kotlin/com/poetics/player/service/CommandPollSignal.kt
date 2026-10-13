package com.poetics.player.service

import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.delay
import kotlinx.coroutines.withTimeoutOrNull

/** A bounded wake-up hint, never a command transport. Owned by the heartbeat service. */
class CommandPollSignal {
    private val hints = Channel<Unit>(Channel.CONFLATED)

    fun request() {
        hints.trySend(Unit)
    }

    suspend fun awaitNext(intervalMs: Long) {
        val hinted = withTimeoutOrNull(intervalMs) { hints.receive(); true } ?: false
        if (hinted) {
            // Bound malicious broadcast floods to at most four additional polls/s.
            // Trailing hints during this window collapse into this same poll.
            delay(COALESCE_MS)
            hints.tryReceive()
        }
    }

    companion object {
        const val COALESCE_MS = 250L
    }
}
