package com.poetics.player.service

import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import kotlinx.coroutines.test.advanceTimeBy
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.jupiter.api.Assertions.*
import org.junit.jupiter.api.Test

@OptIn(ExperimentalCoroutinesApi::class)
class CommandPollSignalTest {
    @Test
    fun `hint flood is bounded and trailing hints coalesce into one wakeup`() = runTest {
        val signal = CommandPollSignal()
        repeat(10_000) { signal.request() }
        val first = async { signal.awaitNext(10_000) }
        runCurrent()
        advanceTimeBy(249)
        repeat(10_000) { signal.request() }
        assertFalse(first.isCompleted)
        advanceTimeBy(1)
        runCurrent()
        assertTrue(first.isCompleted)
        val next = async { signal.awaitNext(10_000) }
        runCurrent()
        advanceTimeBy(9_999)
        assertFalse(next.isCompleted)
        advanceTimeBy(1)
        runCurrent()
        assertTrue(next.isCompleted)
    }

    @Test
    fun `cancellation stops the pending wait without launching detached work`() = runTest {
        val signal = CommandPollSignal()
        val waiter = async { signal.awaitNext(10_000) }
        runCurrent()
        waiter.cancel()
        runCurrent()
        assertTrue(waiter.isCancelled)
        signal.request()
        val next = async { signal.awaitNext(10_000) }
        runCurrent()
        advanceTimeBy(250)
        runCurrent()
        assertTrue(next.isCompleted)
    }
}
