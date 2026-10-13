package com.poetics.kiosk

/** Exercises the real boot receiver without rebooting or broadcasting to fleet apps. */
class SmokeBootReceiver : BootReceiver() {
    override fun acceptsAction(action: String?): Boolean = action == "com.poetics.kiosk.localsmoke.TEST_BOOT"
}
