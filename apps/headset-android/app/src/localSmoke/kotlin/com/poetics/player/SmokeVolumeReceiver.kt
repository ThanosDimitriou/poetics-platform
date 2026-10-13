package com.poetics.player

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioManager

/** Restore test volume without opening a VR activity (which Guardian can block). */
class SmokeVolumeReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (!intent.hasExtra("volume_index")) return
        val audio = context.getSystemService(AudioManager::class.java) ?: return
        val max = audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC)
        val index = intent.getIntExtra("volume_index", 0).coerceIn(0, max)
        audio.setStreamVolume(AudioManager.STREAM_MUSIC, index, 0)
        resultCode = audio.getStreamVolume(AudioManager.STREAM_MUSIC)
    }
}
