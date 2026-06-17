export function isTelemetryFresh(lastHeartbeatAt: string | null | undefined, thresholdMs = 12_000) {
  if (!lastHeartbeatAt) {
    return false;
  }

  return Date.now() - Date.parse(lastHeartbeatAt) < thresholdMs;
}