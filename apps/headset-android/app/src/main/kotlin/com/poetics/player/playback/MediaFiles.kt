package com.poetics.player.playback

import java.io.File
import java.io.IOException

/** Media commands contain literal basenames, never paths or URIs. Unicode is preserved. */
object MediaFiles {
    fun isValidName(name: String): Boolean = name.isNotBlank() && name != "." && name != ".." &&
        name.none { it == '/' || it == '\\' || Character.isISOControl(it) }

    fun resolve(directory: File, name: String): File? {
        // Reject untrusted syntax before querying even directory metadata.
        if (!isValidName(name)) return null
        return try {
            val root = directory.canonicalFile
            val candidate = File(directory, name)
            // Also reject a basename that is a symlink escaping the media folder.
            candidate.takeIf { it.canonicalFile.parentFile == root }
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        }
    }
}
