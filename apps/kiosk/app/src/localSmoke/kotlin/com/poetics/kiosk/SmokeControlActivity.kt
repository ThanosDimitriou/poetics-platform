package com.poetics.kiosk

import android.content.Intent
import android.os.Bundle
import android.util.Log
import androidx.activity.ComponentActivity
import androidx.lifecycle.lifecycleScope
import kotlinx.coroutines.launch

/** ADB-only control surface compiled exclusively into the isolated localSmoke APK. */
class SmokeControlActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val app = application as KioskApp
        lifecycleScope.launch {
            when (intent.getStringExtra("action")) {
                "arm", "arm_only" -> app.kioskManager.arm(
                    videoFileName = requireNotNull(intent.getStringExtra("video")),
                    enableSubtitles = intent.getBooleanExtra("subtitles", false),
                    enableIntro = intent.getBooleanExtra("intro", false),
                )
                "disarm" -> {
                    app.kioskManager.disarm()
                    app.playbackEngine.stop()
                }
                else -> error("Expected arm or disarm")
            }
            Log.i("QuestSmoke", "Kiosk control applied: ${intent.getStringExtra("action")}")
            if (intent.getStringExtra("action") != "arm_only") {
                startActivity(Intent(this@SmokeControlActivity, MainActivity::class.java).apply {
                    putExtra(BootReceiver.EXTRA_AUTO_PLAY, true)
                })
            }
            finish()
        }
    }
}
