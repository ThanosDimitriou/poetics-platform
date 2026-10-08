/**
 * Venue-Grade Offline-First Mutation Queue & Resilient Local PIN Cache
 * Enables LBVR attendants to continue operating during intermittent Wi-Fi,
 * basement dead zones, or expo hall connectivity blackouts.
 */

export type OfflineMutationType =
  | 'pod_update'
  | 'pod_command'
  | 'guest_checkin'
  | 'setup_request_status'
  | 'floor_map_position';

export interface OfflineMutation<T = unknown> {
  id: string;
  type: OfflineMutationType;
  entityId: string;
  payload: T;
  createdAt: string;
  retryCount: number;
}

export interface OfflinePinRecord {
  pin: string;
  guestName: string;
  eventId: string;
  podId?: string | null;
  experienceName?: string;
  isCheckedIn: boolean;
  checkedInAt?: string | null;
  expiresAt: string;
}

const QUEUE_STORAGE_KEY = 'poetics_venue_offline_queue';
const PIN_CACHE_KEY = 'poetics_venue_offline_pins';

// -----------------------------------------------------------------------------
// Mutation Queue Storage
// -----------------------------------------------------------------------------

export function getOfflineQueue(): OfflineMutation[] {
  try {
    const raw = localStorage.getItem(QUEUE_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw) as OfflineMutation[];
  } catch {
    return [];
  }
}

export function saveOfflineQueue(queue: OfflineMutation[]): void {
  try {
    localStorage.setItem(QUEUE_STORAGE_KEY, JSON.stringify(queue));
  } catch (err) {
    console.error('[OfflineQueue] Failed to persist offline queue:', err);
  }
}

export function enqueueOfflineMutation<T = unknown>(
  type: OfflineMutationType,
  entityId: string,
  payload: T
): OfflineMutation<T> {
  const queue = getOfflineQueue();
  const mutation: OfflineMutation<T> = {
    id: `mut-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    type,
    entityId,
    payload,
    createdAt: new Date().toISOString(),
    retryCount: 0,
  };

  queue.push(mutation as OfflineMutation);
  saveOfflineQueue(queue);

  window.dispatchEvent(new CustomEvent('poetics:offline_queue_changed', {
    detail: { count: queue.length, mutation },
  }));

  return mutation;
}

export function removeOfflineMutation(id: string): void {
  const queue = getOfflineQueue();
  const filtered = queue.filter((m) => m.id !== id);
  saveOfflineQueue(filtered);

  window.dispatchEvent(new CustomEvent('poetics:offline_queue_changed', {
    detail: { count: filtered.length },
  }));
}

export function clearOfflineQueue(): void {
  try {
    localStorage.removeItem(QUEUE_STORAGE_KEY);
  } catch (_err) {
    // Ignore storage clear error in restricted/test environment
  }
  window.dispatchEvent(new CustomEvent('poetics:offline_queue_changed', {
    detail: { count: 0 },
  }));
}

// -----------------------------------------------------------------------------
// Mutation Replay Engine
// -----------------------------------------------------------------------------

export type MutationExecutor = (mutation: OfflineMutation) => Promise<boolean>;

export async function flushOfflineQueue(executor: MutationExecutor): Promise<{
  flushedCount: number;
  failedCount: number;
  remainingCount: number;
}> {
  const queue = getOfflineQueue();
  if (queue.length === 0) {
    return { flushedCount: 0, failedCount: 0, remainingCount: 0 };
  }

  let flushedCount = 0;
  let failedCount = 0;
  const remaining: OfflineMutation[] = [];

  for (const mut of queue) {
    try {
      const success = await executor(mut);
      if (success) {
        flushedCount++;
      } else {
        mut.retryCount++;
        failedCount++;
        remaining.push(mut);
      }
    } catch {
      mut.retryCount++;
      failedCount++;
      remaining.push(mut);
    }
  }

  saveOfflineQueue(remaining);

  window.dispatchEvent(new CustomEvent('poetics:offline_queue_flushed', {
    detail: { flushedCount, failedCount, remainingCount: remaining.length },
  }));

  return { flushedCount, failedCount, remainingCount: remaining.length };
}

// -----------------------------------------------------------------------------
// Offline PIN Validation Cache
// -----------------------------------------------------------------------------

export function getOfflinePinCache(): Record<string, OfflinePinRecord> {
  try {
    const raw = localStorage.getItem(PIN_CACHE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, OfflinePinRecord>;
  } catch {
    return {};
  }
}

export function cacheActivePins(records: OfflinePinRecord[]): void {
  try {
    const current = getOfflinePinCache();
    const now = Date.now();

    // Clean expired pins (>24h old)
    for (const [pin, rec] of Object.entries(current)) {
      if (new Date(rec.expiresAt).getTime() < now) {
        delete current[pin];
      }
    }

    for (const rec of records) {
      current[rec.pin] = rec;
    }

    localStorage.setItem(PIN_CACHE_KEY, JSON.stringify(current));
  } catch (err) {
    console.error('[OfflineQueue] Failed to cache pins:', err);
  }
}

export function verifyPinOffline(pin: string): {
  valid: boolean;
  record?: OfflinePinRecord;
  reason?: string;
} {
  const cleanPin = pin.trim().replace(/[^0-9]/g, '');
  const cache = getOfflinePinCache();
  const record = cache[cleanPin] || cache[pin.trim()];

  if (!record) {
    return { valid: false, reason: 'PIN not found in offline venue cache' };
  }

  if (new Date(record.expiresAt).getTime() < Date.now()) {
    return { valid: false, record, reason: 'PIN pass has expired' };
  }

  if (record.isCheckedIn) {
    return { valid: false, record, reason: 'Guest already checked in' };
  }

  return { valid: true, record };
}

export function checkinPinOffline(pin: string, podId?: string): boolean {
  const result = verifyPinOffline(pin);
  if (!result.valid || !result.record) return false;

  const cache = getOfflinePinCache();
  const cleanPin = pin.trim().replace(/[^0-9]/g, '');
  const key = cache[cleanPin] ? cleanPin : pin.trim();

  cache[key].isCheckedIn = true;
  cache[key].checkedInAt = new Date().toISOString();
  if (podId) cache[key].podId = podId;

  try {
    localStorage.setItem(PIN_CACHE_KEY, JSON.stringify(cache));
  } catch (_err) {
    // Ignore storage write error in restricted/test environment
  }

  // Enqueue checkin mutation to synchronize when back online
  enqueueOfflineMutation('guest_checkin', key, {
    pin: key,
    guestName: result.record.guestName,
    eventId: result.record.eventId,
    podId: podId || result.record.podId,
    checkedInAt: cache[key].checkedInAt,
  });

  return true;
}
