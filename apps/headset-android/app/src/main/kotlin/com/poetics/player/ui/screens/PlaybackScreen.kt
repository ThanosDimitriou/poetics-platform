package com.poetics.player.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import android.view.LayoutInflater
import android.widget.FrameLayout
import com.poetics.player.R
import com.poetics.player.playback.VideoType
import com.poetics.player.ui.theme.PoeticsColors

/**
 * Fullscreen playback screen — no controls, no chrome (§3.6).
 *
 * Supports two rendering modes:
 *   - FLAT: Standard PlayerView with a SurfaceView (default).
 *   - SPHERICAL_360 / SPATIAL: Shows a brief loading state while the
 *     ImmersivePlaybackActivity is launching. Spatial rendering is handled
 *     by the Meta Spatial SDK in a separate activity.
 *
 * Guest cannot exit — lock-task mode is active (handled by MainActivity).
 */
@Composable
fun PlaybackScreen(
    player: ExoPlayer?,
    videoType: VideoType,
) {
    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(PoeticsColors.Background),
    ) {
        // ── Video player ────────────────────────────────────
        when (videoType) {
            VideoType.FLAT -> {
                if (player != null) {
                    FlatPlayerView(player)
                }
            }
            VideoType.SPHERICAL_360, VideoType.SPATIAL -> {
                // Spatial playback happens in the ImmersivePlaybackActivity.
                // This screen is briefly visible during the transition.
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "Launching immersive experience…",
                        color = PoeticsColors.TextSecondary,
                    )
                }
            }
        }
    }
}

/**
 * Standard flat video rendering using the default SurfaceView.
 * Standard flat video rendering using a texture-backed PlayerView.
 */
@Composable
private fun FlatPlayerView(player: ExoPlayer) {
    AndroidView(
        factory = { context ->
            LayoutInflater.from(context)
                .inflate(R.layout.player_view_flat, FrameLayout(context), false) as PlayerView
        },
        modifier = Modifier.fillMaxSize(),
        update = { view ->
            view.apply {
                this.player = player
                useController = false
                setShowSubtitleButton(false)
                setShowBuffering(PlayerView.SHOW_BUFFERING_NEVER)
                setKeepContentOnPlayerReset(false)

                // Subtitle styling for VR legibility
                subtitleView?.apply {
                    setPadding(48, 0, 48, 64)
                }
            }
        },
    )
}
