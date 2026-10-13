package com.poetics.player.realtime

import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.mapNotNull
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

/** A wake-up signal deliberately cannot carry a command ID or executable payload. */
data class CommandHint(val deviceId: String)

internal object CommandHintWire {
    const val EVENT = "command_hint"

    fun subscribe(deviceId: String, events: (String) -> Flow<JsonElement>): Flow<CommandHint> {
        // Never subscribe to the old executable `command` event. This distinct
        // event also leaves older firmware on its authoritative polling path.
        return events(EVENT).mapNotNull { payload ->
            val target = ((payload as? JsonObject)?.get("device_id") as? JsonPrimitive)
                ?.takeIf { it.isString }?.content
            if (target != null && target == deviceId && target.isNotBlank()) CommandHint(target) else null
        }
    }
}
