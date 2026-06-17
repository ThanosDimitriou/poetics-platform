package com.poetics.player.playback

import java.io.File

data class TimedSubtitleCue(
    val startMs: Long,
    val endMs: Long,
    val text: String,
)

object SidecarSubtitleParser {

    private const val MAX_LINE_LENGTH = 38

    fun parse(file: File): List<TimedSubtitleCue> {
        return when (file.extension.lowercase()) {
            "srt" -> parseBlocks(file.readText())
            "vtt" -> parseBlocks(
                file.readText()
                    .lineSequence()
                    .filterNot { it.trim().equals("WEBVTT", ignoreCase = true) }
                    .joinToString("\n")
            )
            else -> emptyList()
        }
    }

    private fun parseBlocks(rawText: String): List<TimedSubtitleCue> {
        return rawText
            .replace("\r\n", "\n")
            .replace('\r', '\n')
            .split(Regex("\n{2,}"))
            .mapNotNull(::parseBlock)
    }

    private fun parseBlock(block: String): TimedSubtitleCue? {
        val lines = block
            .lineSequence()
            .map { it.trim() }
            .filter { it.isNotEmpty() }
            .toList()

        val timeLineIndex = lines.indexOfFirst { it.contains("-->") }
        if (timeLineIndex < 0) return null

        val timeParts = lines[timeLineIndex].split("-->", limit = 2)
        if (timeParts.size != 2) return null

        val startMs = parseTimestampMs(timeParts[0]) ?: return null
        val endMs = parseTimestampMs(timeParts[1].trim().substringBefore(' ')) ?: return null
        val text = normalizeCueText(lines.drop(timeLineIndex + 1))
        if (text.isEmpty() || endMs <= startMs) return null

        return TimedSubtitleCue(startMs, endMs, text)
    }

    private fun normalizeCueText(lines: List<String>): String {
        return lines
            .flatMap { wrapLine(it, MAX_LINE_LENGTH) }
            .joinToString("\n")
            .trim()
    }

    private fun wrapLine(line: String, maxLength: Int): List<String> {
        val words = line.trim().split(Regex("\\s+")).filter { it.isNotEmpty() }
        if (words.isEmpty()) return emptyList()

        val wrapped = mutableListOf<String>()
        var currentLine = ""
        words.forEach { word ->
            currentLine = when {
                currentLine.isEmpty() -> word
                currentLine.length + 1 + word.length <= maxLength -> "$currentLine $word"
                else -> {
                    wrapped += currentLine
                    word
                }
            }
        }
        if (currentLine.isNotEmpty()) wrapped += currentLine
        return wrapped
    }

    private fun parseTimestampMs(value: String): Long? {
        val normalized = value.trim().replace(',', '.')
        val parts = normalized.split(':')
        if (parts.size !in 2..3) return null

        val secondsAndMillis = parts.last().split('.', limit = 2)
        if (secondsAndMillis.isEmpty()) return null


        val hours = if (parts.size == 3) parts[0].toLongOrNull() ?: return null else 0L
        val minutes = parts[parts.size - 2].toLongOrNull() ?: return null
        val seconds = secondsAndMillis[0].toLongOrNull() ?: return null
        val millis = secondsAndMillis.getOrNull(1)
            ?.padEnd(3, '0')
            ?.take(3)
            ?.toLongOrNull()
            ?: 0L

        return hours * 3_600_000L + minutes * 60_000L + seconds * 1_000L + millis
    }
}