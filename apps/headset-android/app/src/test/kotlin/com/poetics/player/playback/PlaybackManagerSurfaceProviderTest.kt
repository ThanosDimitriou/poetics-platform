package com.poetics.player.playback

import android.content.Context
import com.poetics.player.network.models.SubtitlePreferences
import io.mockk.every
import io.mockk.mockk
import java.io.File
import java.nio.file.Files
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Assertions.assertFalse
import org.junit.jupiter.api.Assertions.assertNull
import org.junit.jupiter.api.Assertions.assertTrue
import org.junit.jupiter.api.BeforeEach
import org.junit.jupiter.api.Test

/**
 * Verifies that PlaybackManager routes playback through an in-process
 * [PlaybackSurfaceProvider] (UnifiedActivity) when one is registered, and that the
 * host→manager callbacks are gated so stale pushes cannot corrupt state.
 */
class PlaybackManagerSurfaceProviderTest {

    private class FakeProvider : PlaybackSurfaceProvider {
        data class Start(
            val videoFileName: String,
            val experienceId: String,
            val format: VideoFormat,
            val subtitlePreferences: SubtitlePreferences,
            val introVideoFileNames: List<String>,
        )

        val starts = mutableListOf<Start>()
        var stopCalls = 0
        var pauseResult = true
        var resumeResult = true
        var pauseCalls = 0
        var resumeCalls = 0

        override fun startPlayback(
            videoFileName: String,
            experienceId: String,
            format: VideoFormat,
            subtitlePreferences: SubtitlePreferences,
            introVideoFileNames: List<String>,
        ) {
            starts += Start(videoFileName, experienceId, format, subtitlePreferences, introVideoFileNames)
        }

        override fun stopPlayback() { stopCalls++ }
        override fun pausePlayback(): Boolean { pauseCalls++; return pauseResult }
        override fun resumePlayback(): Boolean { resumeCalls++; return resumeResult }
    }

    private lateinit var videoDir: File
    private lateinit var workDir: File
    private lateinit var context: Context
    private lateinit var resolver: VideoFormatResolver
    private lateinit var provider: FakeProvider
    private lateinit var manager: PlaybackManager

    private val sphere = VideoFormat.EQUIRECT_360_2D
    private val stereo180 = VideoFormat(VideoProjection.EQUIRECT_180, VideoStereoMode.LEFT_RIGHT)

    @BeforeEach
    fun setUp() {
        videoDir = Files.createTempDirectory("playback-manager-provider").toFile()
        workDir = Files.createTempDirectory("playback-manager-provider-files").toFile()
        File(videoDir, "main_360.mp4").writeText("video")
        File(videoDir, "intro.mp4").writeText("video")

        context = mockk(relaxed = true)
        every { context.applicationContext } returns context
        every { context.filesDir } returns workDir
        every { context.packageName } returns "com.poetics.player.test"

        resolver = mockk()
        every { resolver.resolve(match { it.name == "main_360.mp4" }) } returns
            ResolvedVideoFormat(sphere, VideoFormatResolutionSource.FRESH_CLASSIFICATION)
        every { resolver.resolve(match { it.name == "intro.mp4" }) } returns
            ResolvedVideoFormat(stereo180, VideoFormatResolutionSource.FRESH_CLASSIFICATION)

        provider = FakeProvider()
        manager = PlaybackManager(context, videoDir, resolver)
        manager.surfaceProvider = provider
    }

    @Test
    fun `play delegates the full queue to the provider with the first item's format`() {
        val prefs = SubtitlePreferences(enabled = true, language = "en")
        val started = manager.play("main_360.mp4", "exp-1", prefs, introVideoFileNames = listOf("intro.mp4"))

        assertTrue(started)
        assertTrue(manager.isUsingSurfaceProvider)
        assertFalse(manager.isLaunchingImmersive)
        assertEquals(PlaybackState.LOADING, manager.playbackState.value)
        assertEquals("exp-1", manager.currentExperienceId.value)
        assertEquals("main_360.mp4", manager.currentVideoFileName.value)
        assertEquals(sphere, manager.videoFormat.value)
        assertNull(manager.errorMessage.value)

        assertEquals(1, provider.starts.size)
        val start = provider.starts.single()
        assertEquals("intro.mp4", start.videoFileName)
        assertEquals(stereo180, start.format)
        assertEquals(listOf("main_360.mp4"), start.introVideoFileNames)
        assertEquals(prefs, start.subtitlePreferences)
        assertEquals("exp-1", start.experienceId)
    }

    @Test
    fun `play skips missing intro items before delegating`() {
        manager.play("main_360.mp4", "exp-2", introVideoFileNames = listOf("missing.mp4", "intro.mp4"))

        val start = provider.starts.single()
        assertEquals("intro.mp4", start.videoFileName)
        assertEquals(listOf("main_360.mp4"), start.introVideoFileNames)
    }

    @Test
    fun `play rejects path traversal before touching the provider`() {
        assertFalse(manager.play("../main_360.mp4", "exp"))
        assertEquals(PlaybackState.ERROR, manager.playbackState.value)
        assertTrue(provider.starts.isEmpty())
        assertFalse(manager.isUsingSurfaceProvider)
    }

    @Test
    fun `replacing playback stops the provider first and starts the new item`() {
        manager.play("main_360.mp4", "exp-1")
        manager.play("intro.mp4", "exp-2")

        assertEquals(1, provider.stopCalls)
        assertEquals(2, provider.starts.size)
        assertEquals("exp-2", manager.currentExperienceId.value)
        assertTrue(manager.isUsingSurfaceProvider)
    }

    @Test
    fun `host state pushes are applied while the provider owns playback`() {
        manager.play("main_360.mp4", "exp-1")

        manager.updateFromUnifiedActivity(12, 300, PlaybackState.PLAYING, "exp-1", "main_360.mp4")

        assertEquals(PlaybackState.PLAYING, manager.playbackState.value)
        assertEquals(12, manager.positionSeconds.value)
        assertEquals(300, manager.durationSeconds.value)
    }

    @Test
    fun `host state pushes are ignored when no in-process playback is active`() {
        manager.updateFromUnifiedActivity(5, 10, PlaybackState.PLAYING, "ghost", "ghost.mp4")

        assertEquals(PlaybackState.IDLE, manager.playbackState.value)
        assertEquals(0, manager.positionSeconds.value)
        assertNull(manager.currentExperienceId.value)
    }

    @Test
    fun `negative host positions are clamped`() {
        manager.play("main_360.mp4", "exp-1")
        manager.updateFromUnifiedActivity(-3, -1, PlaybackState.PLAYING, null, null)

        assertEquals(0, manager.positionSeconds.value)
        assertEquals(0, manager.durationSeconds.value)
        assertEquals("exp-1", manager.currentExperienceId.value)
    }

    @Test
    fun `stop asks the provider to stop and resets to idle`() {
        manager.play("main_360.mp4", "exp-1")
        manager.updateFromUnifiedActivity(12, 300, PlaybackState.PLAYING, null, null)

        manager.stop()

        assertEquals(1, provider.stopCalls)
        assertFalse(manager.isUsingSurfaceProvider)
        assertEquals(PlaybackState.IDLE, manager.playbackState.value)
        assertNull(manager.currentExperienceId.value)
        assertNull(manager.currentVideoFileName.value)
        assertEquals(0, manager.positionSeconds.value)
        assertEquals(VideoFormat.FLAT_2D, manager.videoFormat.value)

        // Late pushes from a host that is still tearing down must not resurrect state.
        manager.updateFromUnifiedActivity(13, 300, PlaybackState.PAUSED, "exp-1", "main_360.mp4")
        assertEquals(PlaybackState.IDLE, manager.playbackState.value)
    }

    @Test
    fun `pause only succeeds while playing and reflects the provider result`() {
        manager.play("main_360.mp4", "exp-1")
        assertFalse(manager.pause(), "LOADING must not be pausable")
        assertEquals(0, provider.pauseCalls)

        manager.updateFromUnifiedActivity(1, 100, PlaybackState.PLAYING, null, null)
        provider.pauseResult = false
        assertFalse(manager.pause())
        assertEquals(PlaybackState.PLAYING, manager.playbackState.value)

        provider.pauseResult = true
        assertTrue(manager.pause())
        assertEquals(PlaybackState.PAUSED, manager.playbackState.value)
        assertEquals(2, provider.pauseCalls)
    }

    @Test
    fun `resume only succeeds while paused and reflects the provider result`() {
        manager.play("main_360.mp4", "exp-1")
        manager.updateFromUnifiedActivity(1, 100, PlaybackState.PLAYING, null, null)
        assertFalse(manager.resume(), "PLAYING must not be resumable")

        manager.pause()
        provider.resumeResult = false
        assertFalse(manager.resume())
        assertEquals(PlaybackState.PAUSED, manager.playbackState.value)

        provider.resumeResult = true
        assertTrue(manager.resume())
        assertEquals(PlaybackState.PLAYING, manager.playbackState.value)
    }

    @Test
    fun `reportError marks the error state and message`() {
        manager.play("main_360.mp4", "exp-1")
        manager.reportError("decoder exploded")

        assertEquals(PlaybackState.ERROR, manager.playbackState.value)
        assertEquals("decoder exploded", manager.errorMessage.value)
    }

    @Test
    fun `a provider that throws on start surfaces an error instead of hanging in LOADING`() {
        manager.surfaceProvider = object : PlaybackSurfaceProvider by provider {
            override fun startPlayback(
                videoFileName: String,
                experienceId: String,
                format: VideoFormat,
                subtitlePreferences: SubtitlePreferences,
                introVideoFileNames: List<String>,
            ) = throw IllegalStateException("scene not ready")
        }

        assertFalse(manager.play("main_360.mp4", "exp-1"))
        assertEquals(PlaybackState.ERROR, manager.playbackState.value)
        assertEquals("scene not ready", manager.errorMessage.value)
    }

    @Test
    fun `updatePosition is a no-op in provider mode`() {
        manager.play("main_360.mp4", "exp-1")
        manager.updateFromUnifiedActivity(42, 100, PlaybackState.PLAYING, null, null)

        manager.updatePosition()

        assertEquals(42, manager.positionSeconds.value)
        assertEquals(PlaybackState.PLAYING, manager.playbackState.value)
    }

    @Test
    fun `release stops the provider and returns to idle`() {
        manager.play("main_360.mp4", "exp-1")
        manager.release()

        assertEquals(1, provider.stopCalls)
        assertFalse(manager.isUsingSurfaceProvider)
        assertEquals(PlaybackState.IDLE, manager.playbackState.value)
    }
}
