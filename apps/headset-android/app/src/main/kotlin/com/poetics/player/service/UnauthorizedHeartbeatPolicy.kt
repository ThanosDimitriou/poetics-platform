package com.poetics.player.service

/** A gateway's single 401 is not sufficient evidence to discard durable pairing. */
class UnauthorizedHeartbeatPolicy(private val rejectionLimit: Int = 3) {
    private var consecutiveRejections = 0

    @Synchronized
    fun recordSuccess() {
        consecutiveRejections = 0
    }

    @Synchronized
    fun recordUnauthorized(): Boolean {
        consecutiveRejections++
        return consecutiveRejections >= rejectionLimit
    }
}
