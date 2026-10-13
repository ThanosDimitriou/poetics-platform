package com.poetics.player.ui

import java.util.Locale

object PairingCode {
    const val LENGTH = 8
    fun normalizeInput(value: String): String = value.uppercase(Locale.ROOT)
        .filter { it in '0'..'9' || it in 'A'..'F' }.take(LENGTH)

    fun isValid(value: String): Boolean = value.length == LENGTH && value.all { it in '0'..'9' || it in 'A'..'F' }
}
