import { describe, expect, it } from 'vitest';
import { hasRecentDeviceSignal } from '@/lib/deviceFreshness';

describe('device liveness independent of sweep labels', () => {
  const now = Date.parse('2026-10-13T12:00:00Z');
  it('expires stale stored online/charging devices without waiting for a cron sweep', () => {
    expect(hasRecentDeviceSignal(now, now - 60_000, now - 60_000, false, 12_000)).toBe(false);
  });
  it('accepts fresh server heartbeat or current live presence', () => {
    expect(hasRecentDeviceSignal(now, now - 5000, 0, false, 12_000)).toBe(true);
    expect(hasRecentDeviceSignal(now, 0, now - 1000, false, 12_000)).toBe(true);
    expect(hasRecentDeviceSignal(now, 0, 0, true, 12_000)).toBe(true);
  });
  it('rejects missing, invalid and future timestamps as freshness proof', () => {
    expect(hasRecentDeviceSignal(now, 0, Number.NaN, false, 12_000)).toBe(false);
    expect(hasRecentDeviceSignal(now, now + 86400_000, now + 86400_000, false, 12_000)).toBe(false);
  });
  it('tolerates a venue PC clock slightly behind the heartbeat server', () => {
    expect(hasRecentDeviceSignal(now, now + 5000, 0, false, 12_000)).toBe(true);
    expect(hasRecentDeviceSignal(now, 0, now + 90_000, false, 12_000)).toBe(true);
    expect(hasRecentDeviceSignal(now, now + 121_000, 0, false, 12_000)).toBe(false);
  });
});
