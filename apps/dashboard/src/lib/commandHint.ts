/** Shared-topic readers must not receive guest names or media/session payloads. */
export function commandHint(deviceId: string, commandId: string, command: string) {
  return { id: commandId, device_id: deviceId, command, payload: {} };
}
