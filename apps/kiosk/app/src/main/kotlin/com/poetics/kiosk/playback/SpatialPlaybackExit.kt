package com.poetics.kiosk.playback

import java.io.File

/** Explicit cross-process exit signal; a transient MainActivity resume is not an exit. */
internal object SpatialPlaybackExit {
    private fun marker(filesDir: File) = File(filesDir, "spatial-playback-exited")

    fun clear(filesDir: File) {
        marker(filesDir).delete()
    }

    fun mark(filesDir: File) {
        marker(filesDir).createNewFile()
    }

    fun consume(filesDir: File): Boolean = marker(filesDir).delete()
}
