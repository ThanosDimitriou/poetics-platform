package com.poetics.kiosk.playback

import android.net.Uri
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import com.poetics.kiosk.Constants
import com.poetics.kiosk.VideoStorage
import java.io.File

/**
 * Resolves sidecar subtitle files for a given video file.
 *
 * Convention:
 *   echoes_of_the_deep.mp4 → echoes_of_the_deep.srt (preferred)
 *                           → echoes_of_the_deep.vtt (fallback)
 *
 * Extracted from the headset app's SubtitleResolver.
 * No runtime coupling — standalone implementation.
 */
object SubtitleResolver {

    private const val TAG = "SubtitleResolver"

    /**
     * Given a video file name, look for matching .srt or .vtt files.
     *
     * @param videoFileName e.g. "echoes_of_the_deep.mp4"
     * @return list of sidecar files sorted by priority (srt > vtt, default first)
     */
    fun findSidecarFiles(
        videoFileName: String,
        videoDir: File = VideoStorage.videoDir(),
    ): List<File> {
        return discoverSidecars(videoFileName, videoDir).map { it.file }
    }

    /**
     * Find the single best sidecar file for a video.
     * Returns null if no matching sidecar exists.
     */
    fun findBestSidecar(
        videoFileName: String,
        videoDir: File = VideoStorage.videoDir(),
    ): File? {
        return discoverSidecars(videoFileName, videoDir).firstOrNull()?.file
    }

    /**
     * Build a MediaItem for a video file, optionally attaching sidecar subtitles.
     *
     * @param videoFileName the video file name
     * @param subtitlesEnabled whether to look for and attach sidecar subtitles
     * @param videoDir the directory containing the video
     * @return MediaItem with optional subtitle configurations
     */
    fun buildMediaItem(
        videoFileName: String,
        subtitlesEnabled: Boolean,
        videoDir: File = VideoStorage.videoDir(),
    ): MediaItem {
        val videoUri = Uri.fromFile(File(videoDir, videoFileName))
        val builder = MediaItem.Builder().setUri(videoUri)

        if (subtitlesEnabled) {
            val sidecars = discoverSidecars(videoFileName, videoDir)
            if (sidecars.isNotEmpty()) {
                val configs = sidecars.map { sidecar ->
                    MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(sidecar.file))
                        .setMimeType(mimeTypeFor(sidecar.file))
                        .setLanguage(sidecar.language)
                        .setLabel(sidecar.file.name)
                        .setSelectionFlags(sidecar.selectionFlags)
                        .build()
                }
                builder.setSubtitleConfigurations(configs)
                Log.i(TAG, "Attached ${configs.size} sidecar subtitle(s) for $videoFileName")
            } else {
                Log.i(TAG, "No sidecar subtitles found for $videoFileName")
            }
        }

        return builder.build()
    }

    /**
     * Does a matching sidecar subtitle file exist for this video?
     */
    fun hasSidecar(
        videoFileName: String,
        videoDir: File = VideoStorage.videoDir(),
    ): Boolean {
        return findBestSidecar(videoFileName, videoDir) != null
    }

    /**
     * List all unique subtitle languages available across all video files.
     */
    fun availableLanguages(
        videoDir: File = VideoStorage.videoDir(),
    ): List<String> {
        return VideoFileProvider.listVideos(videoDir)
            .flatMap { videoFileName ->
                discoverSidecars(videoFileName, videoDir)
                    .mapNotNull { it.language }
                    .distinct()
            }
            .distinct()
    }

    // ── Internal ────────────────────────────────────────────

    internal fun discoverSidecars(
        videoFileName: String,
        videoDir: File,
    ): List<SidecarCandidate> {
        val baseName = videoFileName.substringBeforeLast('.')
        val files = videoDir.listFiles().orEmpty()

        return files
            .asSequence()
            .filter { it.isFile }
            .mapNotNull { file ->
                val extension = file.extension.lowercase()
                if (extension !in Constants.SUBTITLE_EXTENSIONS) return@mapNotNull null
                val stem = file.name.removeSuffix(".${file.extension}")
                when {
                    stem == baseName -> SidecarCandidate(
                        file = file,
                        language = "en",
                        isDefault = true,
                    )
                    stem.startsWith("$baseName.") -> {
                        val language = normalizeLanguageTag(stem.removePrefix("$baseName."))
                            ?: return@mapNotNull null
                        SidecarCandidate(
                            file = file,
                            language = language,
                            isDefault = false,
                        )
                    }
                    else -> null
                }
            }
            .sortedWith(
                compareBy<SidecarCandidate>(
                    { !it.isDefault },
                    { extensionPriority(it.file.extension) },
                    { it.language ?: "" },
                )
            )
            .mapIndexed { index, candidate ->
                SidecarCandidate(
                    file = candidate.file,
                    language = candidate.language,
                    isDefault = candidate.isDefault,
                    selectionFlags = if (index == 0) C.SELECTION_FLAG_DEFAULT else 0,
                )
            }
            .toList()
    }

    private fun mimeTypeFor(file: File): String {
        return when (file.extension.lowercase()) {
            "srt" -> "application/x-subrip"
            "vtt" -> "text/vtt"
            else -> "application/x-subrip"
        }
    }

    private fun normalizeLanguageTag(value: String?): String? {
        return value
            ?.trim()
            ?.replace('_', '-')
            ?.lowercase()
            ?.takeUnless { it.isBlank() || it == "auto" }
    }

    private fun extensionPriority(extension: String): Int {
        return Constants.SUBTITLE_EXTENSIONS.indexOf(extension.lowercase())
            .let { if (it >= 0) it else Constants.SUBTITLE_EXTENSIONS.size }
    }

    internal data class SidecarCandidate(
        val file: File,
        val language: String?,
        val isDefault: Boolean,
        val selectionFlags: Int = 0,
    )
}
