import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  getOfflineQueue,
  saveOfflineQueue,
  enqueueOfflineMutation,
  removeOfflineMutation,
  clearOfflineQueue,
  flushOfflineQueue,
  getOfflinePinCache,
  cacheActivePins,
  verifyPinOffline,
  checkinPinOffline,
  type OfflinePinRecord,
} from '@/lib/offlineQueue';

describe('Venue-Grade Offline Mutation Queue & PIN Cache', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  describe('Mutation Queue', () => {
    it('initializes with an empty queue', () => {
      expect(getOfflineQueue()).toEqual([]);
    });

    it('enqueues mutations and dispatches custom event', () => {
      const eventSpy = vi.fn();
      window.addEventListener('poetics:offline_queue_changed', eventSpy);

      const mut = enqueueOfflineMutation('pod_command', 'pod-1', {
        action: 'play',
        experience_id: 'exp-123',
      });

      expect(mut.id).toMatch(/^mut-/);
      expect(mut.type).toBe('pod_command');
      expect(mut.entityId).toBe('pod-1');
      expect(mut.retryCount).toBe(0);

      const queue = getOfflineQueue();
      expect(queue).toHaveLength(1);
      expect(queue[0].id).toBe(mut.id);

      expect(eventSpy).toHaveBeenCalledTimes(1);
      window.removeEventListener('poetics:offline_queue_changed', eventSpy);
    });

    it('removes a mutation by ID', () => {
      const mut1 = enqueueOfflineMutation('pod_update', 'pod-1', { status: 'occupied' });
      const mut2 = enqueueOfflineMutation('pod_update', 'pod-2', { status: 'available' });

      expect(getOfflineQueue()).toHaveLength(2);
      removeOfflineMutation(mut1.id);

      const remaining = getOfflineQueue();
      expect(remaining).toHaveLength(1);
      expect(remaining[0].id).toBe(mut2.id);
    });

    it('clears all mutations', () => {
      enqueueOfflineMutation('pod_update', 'pod-1', { status: 'occupied' });
      enqueueOfflineMutation('pod_update', 'pod-2', { status: 'available' });

      clearOfflineQueue();
      expect(getOfflineQueue()).toHaveLength(0);
    });

    it('flushes queue and increments retry count on failure', async () => {
      enqueueOfflineMutation('pod_command', 'pod-1', { action: 'pause' });
      enqueueOfflineMutation('guest_checkin', 'pin-123', { pin: '123456' });

      const executor = vi.fn(async (mut) => {
        if (mut.type === 'pod_command') return true;
        return false; // guest_checkin fails
      });

      const result = await flushOfflineQueue(executor);

      expect(result.flushedCount).toBe(1);
      expect(result.failedCount).toBe(1);
      expect(result.remainingCount).toBe(1);

      const remainingQueue = getOfflineQueue();
      expect(remainingQueue).toHaveLength(1);
      expect(remainingQueue[0].type).toBe('guest_checkin');
      expect(remainingQueue[0].retryCount).toBe(1);
    });
  });

  describe('Offline PIN Cache & Validation', () => {
    const mockPins: OfflinePinRecord[] = [
      {
        pin: '123456',
        guestName: 'Elena Rostova',
        eventId: 'evt-001',
        podId: 'pod-1',
        experienceName: 'Solar Odyssey',
        isCheckedIn: false,
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(), // 1 hour future
      },
      {
        pin: '654321',
        guestName: 'Marcus Vance',
        eventId: 'evt-001',
        isCheckedIn: true,
        checkedInAt: new Date(Date.now() - 600 * 1000).toISOString(),
        expiresAt: new Date(Date.now() + 3600 * 1000).toISOString(),
      },
      {
        pin: '999999',
        guestName: 'Expired Guest',
        eventId: 'evt-002',
        isCheckedIn: false,
        expiresAt: new Date(Date.now() - 3600 * 1000).toISOString(), // 1 hour past
      },
    ];

    it('caches and retrieves active pins', () => {
      cacheActivePins(mockPins);
      const cache = getOfflinePinCache();
      expect(cache['123456']).toBeDefined();
      expect(cache['123456'].guestName).toBe('Elena Rostova');
    });

    it('validates active, un-checked-in PIN', () => {
      cacheActivePins(mockPins);
      const res = verifyPinOffline('123456');
      expect(res.valid).toBe(true);
      expect(res.record?.guestName).toBe('Elena Rostova');
    });

    it('handles formatted PIN strings (e.g. spaces or dashes)', () => {
      cacheActivePins(mockPins);
      const res = verifyPinOffline(' 123-456 ');
      expect(res.valid).toBe(true);
      expect(res.record?.guestName).toBe('Elena Rostova');
    });

    it('rejects unknown PIN', () => {
      cacheActivePins(mockPins);
      const res = verifyPinOffline('000000');
      expect(res.valid).toBe(false);
      expect(res.reason).toContain('not found');
    });

    it('rejects already checked-in PIN', () => {
      cacheActivePins(mockPins);
      const res = verifyPinOffline('654321');
      expect(res.valid).toBe(false);
      expect(res.reason).toContain('already checked in');
    });

    it('rejects expired PIN', () => {
      cacheActivePins(mockPins);
      const res = verifyPinOffline('999999');
      expect(res.valid).toBe(false);
      expect(res.reason).toContain('expired');
    });

    it('performs offline check-in and enqueues sync mutation', () => {
      cacheActivePins(mockPins);
      const checkinSuccess = checkinPinOffline('123456', 'pod-3');

      expect(checkinSuccess).toBe(true);

      // Verify cached record is updated
      const cache = getOfflinePinCache();
      expect(cache['123456'].isCheckedIn).toBe(true);
      expect(cache['123456'].podId).toBe('pod-3');
      expect(cache['123456'].checkedInAt).toBeDefined();

      // Subsequent verify fails with already checked in
      const secondVerify = verifyPinOffline('123456');
      expect(secondVerify.valid).toBe(false);
      expect(secondVerify.reason).toContain('already checked in');

      // Verify an offline mutation was enqueued
      const queue = getOfflineQueue();
      expect(queue).toHaveLength(1);
      expect(queue[0].type).toBe('guest_checkin');
      expect(queue[0].entityId).toBe('123456');
      expect((queue[0].payload as { podId?: string }).podId).toBe('pod-3');
    });
  });
});
