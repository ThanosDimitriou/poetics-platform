package com.poetics.player.playback

import android.content.Context
import android.util.Log
import java.io.File
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json

interface VideoFormatResolver {
    fun resolve(videoFile: File): ResolvedVideoFormat
}

internal class CachedVideoFormatResolver private constructor(
    private val cache: VideoFormatCache,
) : VideoFormatResolver {

    override fun resolve(videoFile: File): ResolvedVideoFormat {
        return cache.resolve(videoFile) { file -> VideoFormat.resolveVideoFile(file) }
    }

    companion object {
        private const val CACHE_FILE_NAME = "video-format-cache.json"

        fun create(context: Context): VideoFormatResolver {
            val cacheFile = File(context.filesDir, CACHE_FILE_NAME)
            return CachedVideoFormatResolver(VideoFormatCache(cacheFile))
        }
    }
}

internal class VideoFormatCache(private val cacheFile: File) {

    private val json = Json {
        encodeDefaults = true
        ignoreUnknownKeys = true
        prettyPrint = true
    }

    private val entriesByPath = mutableMapOf<String, CacheEntry>()

    init {
        loadFromDisk()
    }

    @Synchronized
    fun resolve(
        videoFile: File,
        classifier: (File) -> ResolvedVideoFormat,
    ): ResolvedVideoFormat {
        val signature = VideoFileSignature.from(videoFile) ?: return classifier(videoFile)

        val cachedEntry = entriesByPath[signature.path]
        if (cachedEntry != null && cachedEntry.matches(signature)) {
            return ResolvedVideoFormat(cachedEntry.toVideoFormat(), VideoFormatResolutionSource.CACHE_HIT)
        }

        if (cachedEntry != null) {
            Log.i(TAG, "Video format cache stale for ${signature.path}; invalidating entry")
            entriesByPath.remove(signature.path)
        }

        val resolved = classifier(videoFile)
        entriesByPath[signature.path] = CacheEntry.from(signature, resolved.format)
        persistLocked()
        return resolved
    }

    private fun loadFromDisk() {
        if (!cacheFile.exists()) return

        runCatching {
            json.decodeFromString(CacheSnapshot.serializer(), cacheFile.readText())
        }.onSuccess { snapshot ->
            if (snapshot.version != CACHE_SCHEMA_VERSION) {
                Log.i(TAG, "Ignoring video format cache version ${snapshot.version}; expected $CACHE_SCHEMA_VERSION")
                entriesByPath.clear()
                return@onSuccess
            }

            snapshot.entries.forEach { entry ->
                entry.toCacheEntry()?.let { entriesByPath[it.path] = it }
            }
        }.onFailure { error ->
            Log.w(TAG, "Ignoring malformed video format cache at ${cacheFile.absolutePath}", error)
            entriesByPath.clear()
        }
    }

    private fun persistLocked() {
        runCatching {
            cacheFile.parentFile?.mkdirs()
            val snapshot = CacheSnapshot(entries = entriesByPath.values.sortedBy { it.path })
            cacheFile.writeText(json.encodeToString(CacheSnapshot.serializer(), snapshot))
        }.onFailure { error ->
            Log.w(TAG, "Failed to persist video format cache to ${cacheFile.absolutePath}", error)
        }
    }

    @Serializable
    private data class CacheSnapshot(
        val version: Int = CACHE_SCHEMA_VERSION,
        val entries: List<CacheEntry> = emptyList(),
    )

    @Serializable
    private data class CacheEntry(
        val path: String,
        val sizeBytes: Long,
        val lastModifiedMs: Long,
        val projection: String,
        val stereoMode: String,
    ) {
        fun matches(signature: VideoFileSignature): Boolean {
            return path == signature.path &&
                sizeBytes == signature.sizeBytes &&
                lastModifiedMs == signature.lastModifiedMs
        }

        fun toVideoFormat(): VideoFormat {
            return VideoFormat(
                VideoProjection.valueOf(projection),
                VideoStereoMode.valueOf(stereoMode),
            )
        }

        fun toCacheEntry(): CacheEntry? {
            return runCatching {
                VideoProjection.valueOf(projection)
                VideoStereoMode.valueOf(stereoMode)
                this
            }.getOrNull()
        }

        companion object {
            fun from(signature: VideoFileSignature, format: VideoFormat): CacheEntry {
                return CacheEntry(
                    path = signature.path,
                    sizeBytes = signature.sizeBytes,
                    lastModifiedMs = signature.lastModifiedMs,
                    projection = format.projection.name,
                    stereoMode = format.stereoMode.name,
                )
            }
        }
    }

    private data class VideoFileSignature(
        val path: String,
        val sizeBytes: Long,
        val lastModifiedMs: Long,
    ) {
        companion object {
            fun from(videoFile: File): VideoFileSignature? {
                if (!videoFile.exists() || !videoFile.isFile) return null

                return VideoFileSignature(
                    path = videoFile.absolutePath,
                    sizeBytes = videoFile.length(),
                    lastModifiedMs = videoFile.lastModified(),
                )
            }
        }
    }

    companion object {
        private const val TAG = "VideoFormatCache"
        private const val CACHE_SCHEMA_VERSION = 5
    }
}