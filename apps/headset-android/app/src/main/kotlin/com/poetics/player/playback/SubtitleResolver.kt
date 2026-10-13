package com.poetics.player.playback

import android.net.Uri
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import com.poetics.player.Constants
import com.poetics.player.network.models.SubtitlePreferences
import java.io.File

data class SidecarSubtitleAsset(
    val id: String,
    val file: File,
    val mimeType: String,
    val language: String?,
    val selectionFlags: Int,
)

data class PreparedSubtitleMedia(
    val mediaItem: MediaItem,
    val sidecars: List<SidecarSubtitleAsset>,
)

/**
 * Resolves sidecar subtitle files for a given video file.
 *
 * Convention (§3.7):
 *   echoes_of_the_deep.mp4 → echoes_of_the_deep.srt (preferred)
 *                           → echoes_of_the_deep.vtt (fallback)
 *
 * Embedded subtitle tracks inside the container are handled automatically
 * by Media3/ExoPlayer — this class only handles external sidecar files.
 */
object SubtitleResolver {

    private const val TAG = "SubtitleResolver"

    private val SUBTITLE_EXTENSIONS = listOf("srt", "vtt")

    fun findSidecarFile(videoFileName: String): File? {
        return findSidecarFile(videoFileName, File(Constants.VIDEO_DIR))
    }

    internal fun findSidecarFile(videoFileName: String, videoDir: File): File? {
        return discoverSidecars(videoFileName, videoDir).firstOrNull()?.file
    }

    /**
     * Given a video file name, look for a matching .srt or .vtt file in VIDEO_DIR.
     *
     * @param videoFileName e.g. "echoes_of_the_deep.mp4"
     * @return MediaItem.SubtitleConfiguration or null if no sidecar found
     */
    fun findSidecar(videoFileName: String): MediaItem.SubtitleConfiguration? {
        return findSidecar(videoFileName, File(Constants.VIDEO_DIR))
    }

    internal fun findSidecar(
        videoFileName: String,
        videoDir: File,
    ): MediaItem.SubtitleConfiguration? {
        val sidecar = discoverSidecars(videoFileName, videoDir).firstOrNull() ?: return null
        Log.i(
            TAG,
            "Sidecar candidate for $videoFileName: ${sidecar.file.absolutePath} " +
                "length=${sidecar.file.length()} canRead=${sidecar.file.canRead()} mimeType=${sidecar.mimeType}"
        )
        return subtitleConfigurationFor(sidecar)
    }

    fun preparePlayback(
        videoFileName: String,
        preferences: SubtitlePreferences,
    ): PreparedSubtitleMedia {
        return preparePlayback(videoFileName, preferences, File(Constants.VIDEO_DIR))
    }

    internal fun preparePlayback(
        videoFileName: String,
        preferences: SubtitlePreferences,
        videoDir: File,
    ): PreparedSubtitleMedia {
        return preparePlayback(videoFileName, preferences, videoDir, videoUri(videoFileName, videoDir))
    }

    internal fun preparePlayback(
        videoFileName: String,
        preferences: SubtitlePreferences,
        videoDir: File,
        videoUri: Uri,
    ): PreparedSubtitleMedia {
        require(MediaFiles.resolve(videoDir, videoFileName) != null) { "Invalid media file name" }
        val mediaItemBuilder = MediaItem.Builder().setUri(videoUri)
        val sidecars = if (preferences.enabled) discoverSidecars(videoFileName, videoDir) else emptyList()

        if (sidecars.isNotEmpty()) {
            mediaItemBuilder.setSubtitleConfigurations(sidecars.map(::subtitleConfigurationFor))
            Log.i(TAG, "Attached ${sidecars.size} sidecar subtitle configuration(s) for $videoFileName")
        } else {
            Log.i(TAG, "No active sidecar subtitles for $videoFileName preferences=$preferences")
        }

        return PreparedSubtitleMedia(mediaItemBuilder.build(), sidecars)
    }

    fun mediaItemForVideo(videoFileName: String): MediaItem {
        return mediaItemForVideo(videoFileName, File(Constants.VIDEO_DIR))
    }

    internal fun mediaItemForVideo(videoFileName: String, videoDir: File): MediaItem {
        return mediaItemForVideo(videoFileName, videoDir, videoUri(videoFileName, videoDir))
    }

    internal fun mediaItemForVideo(
        videoFileName: String,
        videoDir: File,
        videoUri: Uri,
    ): MediaItem {
        require(MediaFiles.resolve(videoDir, videoFileName) != null) { "Invalid media file name" }
        val mediaItemBuilder = MediaItem.Builder().setUri(videoUri)

        findSidecar(videoFileName, videoDir)?.let { subtitle ->
            Log.i(TAG, "Sidecar subtitle found for $videoFileName")
            mediaItemBuilder.setSubtitleConfigurations(listOf(subtitle))
        } ?: Log.i(TAG, "No sidecar subtitle found for $videoFileName in ${videoDir.absolutePath}")

        return mediaItemBuilder.build().also { mediaItem ->
            Log.i(
                TAG,
                "MediaItem for $videoFileName has " +
                    "${mediaItem.localConfiguration?.subtitleConfigurations?.size ?: 0} subtitle configuration(s)"
            )
        }
    }

    internal fun discoverSidecars(videoFileName: String, videoDir: File): List<SidecarSubtitleAsset> {
        if (MediaFiles.resolve(videoDir, videoFileName) == null) return emptyList()
        val baseName = videoFileName.substringBeforeLast('.')
        val files = videoDir.listFiles().orEmpty()

        return files
            .asSequence()
            .filter { MediaFiles.resolve(videoDir, it.name) != null && it.isFile }
            .mapNotNull { file ->
                val extension = file.extension.lowercase()
                if (extension !in SUBTITLE_EXTENSIONS) {
                    return@mapNotNull null
                }
                val stem = file.name.removeSuffix(".${file.extension}")
                when {
                    stem == baseName -> DiscoveredSidecar(file = file, language = "en", isDefault = true)
                    stem.startsWith("$baseName.") -> {
                        val language = normalizeLanguageTag(stem.removePrefix("$baseName.")) ?: return@mapNotNull null
                        DiscoveredSidecar(file = file, language = language, isDefault = false)
                    }
                    else -> null
                }
            }
            .sortedWith(
                compareBy<DiscoveredSidecar>({ !it.isDefault }, { extensionPriority(it.file.extension) }, { it.language ?: "" })
            )
            .mapIndexed { index, sidecar ->
                SidecarSubtitleAsset(
                    id = sidecar.file.name,
                    file = sidecar.file,
                    mimeType = mimeTypeFor(sidecar.file),
                    language = sidecar.language,
                    selectionFlags = if (index == 0) C.SELECTION_FLAG_DEFAULT else 0,
                )
            }
            .toList()
    }

    fun reportableTracks(): List<String> {
        return reportableTracks(File(Constants.VIDEO_DIR))
    }

    internal fun reportableTracks(videoDir: File): List<String> {
        return listVideoFiles(videoDir)
            .asSequence()
            .flatMap { videoFileName -> reportableTracksForVideo(videoFileName, videoDir).asSequence() }
            .distinct()
            .toList()
    }

    internal fun reportableTracksForVideo(videoFileName: String, videoDir: File): List<String> {
        return discoverSidecars(videoFileName, videoDir)
            .mapNotNull { it.language }
            .distinct()
    }

    /**
     * Check whether a video file exists in VIDEO_DIR.
     */
    fun videoExists(videoFileName: String): Boolean {
        return MediaFiles.resolve(File(Constants.VIDEO_DIR), videoFileName)?.isFile == true
    }

    /**
     * Get the full file Uri for a video in VIDEO_DIR.
     */
    fun videoUri(videoFileName: String): Uri {
        return videoUri(videoFileName, File(Constants.VIDEO_DIR))
    }

    internal fun videoUri(videoFileName: String, videoDir: File): Uri {
        return Uri.fromFile(requireNotNull(MediaFiles.resolve(videoDir, videoFileName)) { "Invalid media file name" })
    }

    /**
     * List all video files in VIDEO_DIR (for admin panel diagnostics).
     */
    fun listVideoFiles(): List<String> {
        val dir = File(Constants.VIDEO_DIR)
        return listVideoFiles(dir)
    }

    internal fun listVideoFiles(videoDir: File): List<String> {
        val dir = videoDir
        if (!dir.exists() || !dir.isDirectory) return emptyList()
        return dir.listFiles()
            ?.filter { MediaFiles.resolve(videoDir, it.name) != null && it.isFile && it.extension.lowercase() in listOf("mp4", "mkv", "webm") }
            ?.map { it.name }
            ?.sorted()
            ?: emptyList()
    }

    private fun subtitleConfigurationFor(sidecar: SidecarSubtitleAsset): MediaItem.SubtitleConfiguration {
        return MediaItem.SubtitleConfiguration.Builder(Uri.fromFile(sidecar.file))
            .setMimeType(sidecar.mimeType)
            .setLanguage(sidecar.language)
            .setLabel(sidecar.id)
            .setSelectionFlags(sidecar.selectionFlags)
            .build()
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
        return SUBTITLE_EXTENSIONS.indexOf(extension.lowercase()).let { if (it >= 0) it else SUBTITLE_EXTENSIONS.size }
    }

    private data class DiscoveredSidecar(
        val file: File,
        val language: String?,
        val isDefault: Boolean,
    )
}
