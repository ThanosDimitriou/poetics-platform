export const DEVICE_CLOCK_SKEW_MS = 120_000;

export function hasRecentDeviceSignal(now: number, lastSeen: number, heartbeat: number, isPresent: boolean, telemetryWindowMs: number): boolean {
  // Server times may be slightly ahead of an operator PC. Tolerate bounded
  // clock skew without treating arbitrarily future timestamps as liveness.
  const recent = (stamp: number, windowMs: number) => Number.isFinite(stamp) && stamp > 0
    && stamp - now <= DEVICE_CLOCK_SKEW_MS && Math.max(0, now - stamp) < windowMs;
  // Stored online/charging labels are not proof of liveness when a sweep stalls.
  return isPresent || recent(lastSeen, 45_000) || recent(heartbeat, telemetryWindowMs);
}
