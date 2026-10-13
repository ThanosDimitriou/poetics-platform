import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheActivePins, checkinPinOffline, enqueueOfflineMutation, flushOfflineQueue, getOfflineQueue, verifyPinOffline, type OfflinePinRecord } from '@/lib/offlineQueue';

const scope = { organizationId: 'org-a', userId: 'alice' };
const otherOrg = { ...scope, organizationId: 'org-b' };
const otherUser = { ...scope, userId: 'bob' };
const pin = (): OfflinePinRecord => ({ bookingId: 'booking-a', pin: '123456', guestName: 'Guest', eventId: 'event-a', isCheckedIn: false, expiresAt: new Date(Date.now() + 3600_000).toISOString() });

describe('scoped persistent offline operations', () => {
  beforeEach(() => { localStorage.clear(); vi.restoreAllMocks(); });

  it('isolates both tenant and operator, including PIN caches', () => {
    enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'Needs cleaning' });
    cacheActivePins(scope, [pin()]);
    expect(getOfflineQueue(scope)).toHaveLength(1);
    for (const stranger of [otherOrg, otherUser]) {
      expect(getOfflineQueue(stranger)).toEqual([]);
      expect(verifyPinOffline(stranger, '123456').valid).toBe(false);
    }
  });

  it('preserves work enqueued while an older mutation is in flight', async () => {
    enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'first' });
    await flushOfflineQueue(scope, async () => {
      enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'second' });
      return true;
    });
    expect(getOfflineQueue(scope).map(m => m.payload)).toEqual([{ notes: 'second' }]);
  });

  it('stops at the first failure so retries cannot overwrite newer work', async () => {
    enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'first' });
    enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'second' });
    const executor = vi.fn().mockResolvedValue(false);
    expect((await flushOfflineQueue(scope, executor)).remainingCount).toBe(2);
    expect(executor).toHaveBeenCalledTimes(1);
    expect(getOfflineQueue(scope)[0].retryCount).toBe(1);
  });

  it('coalesces simultaneous flushes', async () => {
    enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'first' });
    const executor = vi.fn().mockResolvedValue(true);
    await Promise.all([flushOfflineQueue(scope, executor), flushOfflineQueue(scope, executor)]);
    expect(executor).toHaveBeenCalledTimes(1);
  });

  it('never acknowledges an offline save when storage is full', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    expect(() => enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'lost' })).toThrow(/storage/i);
  });

  it('ignores old unscoped storage and rejects malformed records', () => {
    localStorage.setItem('poetics_venue_offline_queue', JSON.stringify([{ type: 'pod_command' }]));
    localStorage.setItem('poetics_venue_offline_pins', JSON.stringify({ '123456': pin() }));
    expect(getOfflineQueue(scope)).toEqual([]);
    expect(verifyPinOffline(scope, '123456').valid).toBe(false);
    expect(() => enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { organization_id: 'org-b' })).toThrow();
    expect(() => enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { launch_state: 'launched' })).toThrow();
  });

  it('queues a stable booking ID before reporting check-in, preventing repeat admission', async () => {
    cacheActivePins(scope, [pin()]);
    expect((await checkinPinOffline(scope, ' 123-456 '))?.bookingId).toBe('booking-a');
    expect(getOfflineQueue(scope)[0]).toMatchObject({ type: 'guest_checkin', entityId: 'booking-a' });
    expect(verifyPinOffline(scope, '123456').reason).toMatch(/already/i);
    expect(await checkinPinOffline(scope, '123456')).toBeNull();
    // A background refresh cannot undo a locally pending check-in.
    cacheActivePins(scope, [pin()]);
    expect(verifyPinOffline(scope, '123456').valid).toBe(false);
  });

  it('replaces a complete cache snapshot, removing cancelled/removed passes', () => {
    cacheActivePins(scope, [pin()]);
    cacheActivePins(scope, []);
    expect(verifyPinOffline(scope, '123456').valid).toBe(false);
  });

  it('rejects expired, invalid-expiry and ambiguous PINs', () => {
    for (const expiresAt of ['invalid', new Date(Date.now() - 1).toISOString()]) {
      cacheActivePins(scope, [{ ...pin(), expiresAt }]);
      expect(verifyPinOffline(scope, '123456').valid).toBe(false);
    }
    cacheActivePins(scope, [pin(), { ...pin(), bookingId: 'booking-b', eventId: 'event-b' }]);
    expect(verifyPinOffline(scope, '123456').valid).toBe(false);
    expect(verifyPinOffline(scope, 'poetics-booking:booking-a').valid).toBe(true);
  });

  it('expires passes at venue midnight even while the browser date and TTL remain valid', () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date('2026-10-13T20:30:00Z'));
      cacheActivePins(scope, [{ ...pin(), timeZone: 'Europe/Athens', eventDate: '2026-10-13', expiresAt: '2026-10-14T04:30:00Z' }]);
      expect(verifyPinOffline(scope, '123456').valid).toBe(true);
      vi.setSystemTime(new Date('2026-10-13T21:01:00Z'));
      expect(verifyPinOffline(scope, '123456').reason).toMatch(/not for today at the venue/);
    } finally { vi.useRealTimers(); }
  });
});
