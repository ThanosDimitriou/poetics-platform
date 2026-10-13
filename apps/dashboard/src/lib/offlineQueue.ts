import { z } from 'zod';

export interface OfflineScope { organizationId: string; userId: string }
// Playback commands are deliberately excluded: a delayed launch/stop can affect
// a different guest session. Only idempotent venue record edits are replayable.
export type OfflineMutationType = 'pod_update' | 'guest_checkin' | 'setup_request_status';
const podPatch = z.object({
  name: z.string().max(100).optional(), notes: z.string().max(1000).optional(),
  status: z.enum(['Active', 'Inactive', 'Error']).optional(),
  x_position: z.number().min(0).max(100).optional(), y_position: z.number().min(0).max(100).optional(),
  sort_order: z.number().int().min(0).optional(), updated_by: z.string().max(100).optional(),
  headset_serial: z.string().nullable().optional(), pod_code: z.string().nullable().optional(),
  in_service_since: z.string().nullable().optional(), health_status: z.enum(['excellent', 'good', 'bad']).nullable().optional(),
}).strict().refine(p => Object.keys(p).length > 0);
const setupPatch = z.object({
  status: z.enum(['acknowledged', 'completed', 'cancelled']),
  acknowledged_by: z.string().max(100).optional(), acknowledged_at: z.string().datetime().optional(),
  completed_by: z.string().max(100).optional(), completed_at: z.string().datetime().optional(),
}).strict();
const checkinPatch = z.object({ booking_id: z.string().min(1), event_id: z.string().min(1) }).strict();
const base = z.object({
  id: z.string(), organizationId: z.string().min(1), userId: z.string().min(1),
  entityId: z.string().min(1), createdAt: z.string().datetime(), order: z.number(),
  retryCount: z.number().int().nonnegative(), lastError: z.string().optional(),
});
const mutationSchema = z.discriminatedUnion('type', [
  base.extend({ type: z.literal('pod_update'), payload: podPatch }),
  base.extend({ type: z.literal('setup_request_status'), payload: setupPatch }),
  base.extend({ type: z.literal('guest_checkin'), payload: checkinPatch }),
]);
export type OfflineMutation = z.infer<typeof mutationSchema>;
const pinSchema = z.object({
  bookingId: z.string().min(1), pin: z.string().regex(/^\d{6}$/), guestName: z.string(), eventId: z.string().min(1),
  podId: z.string().nullable().optional(), experienceName: z.string().optional(),
  timeslot: z.string().optional(), eventName: z.string().optional(), eventDate: z.string().optional(),
  timeZone: z.string().optional(),
  isCheckedIn: z.boolean(), checkedInAt: z.string().nullable().optional(), expiresAt: z.string(),
});
export type OfflinePinRecord = z.infer<typeof pinSchema>;
const PREFIX = 'poetics:offline:v2:';
export const OFFLINE_CHANGED = 'poetics:offline_queue_changed';
export function offlineScopeKey(scope: OfflineScope): string {
  if (!scope.organizationId || !scope.userId) throw new Error('An authenticated organization is required');
  return `${PREFIX}${encodeURIComponent(scope.organizationId)}:${encodeURIComponent(scope.userId)}:`;
}
const changed = () => window.dispatchEvent(new Event(OFFLINE_CHANGED));
function persist(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch { throw new Error('Offline storage is unavailable or full. Reconnect before making changes.'); }
}
export function getOfflineQueue(scope: OfflineScope | null): OfflineMutation[] {
  if (!scope) return [];
  const prefix = `${offlineScopeKey(scope)}mutation:`;
  const mutations: OfflineMutation[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(prefix)) continue;
    try {
      const parsed = mutationSchema.safeParse(JSON.parse(localStorage.getItem(key) || 'null'));
      if (parsed.success && parsed.data.organizationId === scope.organizationId && parsed.data.userId === scope.userId) mutations.push(parsed.data);
    } catch { /* Never replay corrupt or legacy unscoped data. */ }
  }
  return mutations.sort((a, b) => a.order - b.order || a.id.localeCompare(b.id));
}
export function enqueueOfflineMutation(scope: OfflineScope, type: OfflineMutationType, entityId: string, payload: unknown): OfflineMutation {
  const queue = getOfflineQueue(scope);
  const mutation = mutationSchema.parse({ ...scope, type, entityId, payload,
    id: crypto.randomUUID(), createdAt: new Date().toISOString(),
    order: Math.max(Date.now(), (queue.at(-1)?.order ?? 0) + 1), retryCount: 0,
  });
  persist(`${offlineScopeKey(scope)}mutation:${mutation.id}`, mutation);
  changed();
  return mutation;
}
export function removeOfflineMutation(scope: OfflineScope, id: string): void {
  localStorage.removeItem(`${offlineScopeKey(scope)}mutation:${id}`);
  changed();
}
export function clearOfflineQueue(scope: OfflineScope): void {
  for (const mutation of getOfflineQueue(scope)) removeOfflineMutation(scope, mutation.id);
}
export function clearOfflineUserCache(userId: string): void {
  const keys = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i));
  // Unsent work remains bound to the original operator and organization. Token
  // expiry/sign-out must not silently delete work; PII pass snapshots are cleared.
  for (const key of keys) if (key?.startsWith(PREFIX) && key.slice(PREFIX.length).split(':')[1] === encodeURIComponent(userId) && !key.includes(':mutation:')) localStorage.removeItem(key);
  changed();
}

type FlushResult = { flushedCount: number; failedCount: number; remainingCount: number };
const inFlight = new Map<string, Promise<FlushResult>>();
export function flushOfflineQueue(scope: OfflineScope, executor: (mutation: OfflineMutation) => Promise<boolean>, active = () => true): Promise<FlushResult> {
  const key = offlineScopeKey(scope);
  const running = inFlight.get(key);
  if (running) return running;
  const run = async (): Promise<FlushResult> => {
    let flushedCount = 0;
    let failedCount = 0;
    for (const mutation of getOfflineQueue(scope)) {
      if (!active()) break;
      try {
        if (Date.now() - Date.parse(mutation.createdAt) > 24 * 3600_000) throw new Error('Change is over 24 hours old. Review and discard it before continuing.');
        if (!await executor(mutation)) throw new Error('Server rejected this change. Retry or review it.');
        removeOfflineMutation(scope, mutation.id);
        flushedCount++;
      } catch (error) {
        if (!active()) break; // Scope teardown pauses work; it is not a rejected edit.
        // Do not overwrite newly appended records, or resurrect work cleared on logout.
        if (localStorage.getItem(`${key}mutation:${mutation.id}`)) persist(`${key}mutation:${mutation.id}`, {
          ...mutation, retryCount: mutation.retryCount + 1,
          lastError: error instanceof Error ? error.message : 'Synchronization failed',
        });
        failedCount++;
        break; // Preserve ordering, including dependent edits to the same entity.
      }
    }
    changed();
    return { flushedCount, failedCount, remainingCount: getOfflineQueue(scope).length };
  };
  // Web Locks serialize replay across tabs; every mutation is also idempotent.
  const promise = (async () => navigator.locks ? await navigator.locks.request(key, run) : await run())()
    .finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

export function getOfflinePinCache(scope: OfflineScope): OfflinePinRecord[] {
  try { return z.array(pinSchema).parse(JSON.parse(localStorage.getItem(`${offlineScopeKey(scope)}pins`) || '[]')); }
  catch { return []; }
}
export function cacheActivePins(scope: OfflineScope, records: OfflinePinRecord[]): void {
  persist(`${offlineScopeKey(scope)}pins`, z.array(pinSchema).parse(records));
}
export function verifyPinOffline(scope: OfflineScope, input: string): { valid: boolean; record?: OfflinePinRecord; reason?: string } {
  const bookingId = input.startsWith('poetics-booking:') ? input.slice(16) : null;
  const normalized = input.trim().replace(/[ -]/g, '');
  const matches = getOfflinePinCache(scope).filter(p => bookingId ? p.bookingId === bookingId : p.pin === normalized);
  if (matches.length !== 1) return { valid: false, reason: matches.length ? 'Ambiguous code. Scan the booking QR instead.' : 'Pass not found in this organization’s offline cache. Reconnect to verify it.' };
  const record = matches[0];
  if (record.timeZone) {
    try {
      const venueDate = new Intl.DateTimeFormat('en-CA', { timeZone: record.timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
      if (venueDate !== record.eventDate) return { valid: false, record, reason: 'Pass is not for today at the venue. Reconnect to verify it.' };
    } catch { return { valid: false, reason: 'Invalid venue time zone. Reconnect to verify this pass.' }; }
  }
  if (!(Date.parse(record.expiresAt) > Date.now())) return { valid: false, record, reason: 'Cached pass has expired. Reconnect to verify it.' };
  if (record.isCheckedIn || getOfflineQueue(scope).some(m => m.type === 'guest_checkin' && m.entityId === record.bookingId)) return { valid: false, record, reason: 'Guest already checked in on this station' };
  return { valid: true, record };
}
export async function checkinPinOffline(scope: OfflineScope, input: string): Promise<OfflinePinRecord | null> {
  const checkin = () => {
  const result = verifyPinOffline(scope, input);
  if (!result.valid || !result.record) return null;
  enqueueOfflineMutation(scope, 'guest_checkin', result.record.bookingId, { booking_id: result.record.bookingId, event_id: result.record.eventId });
  return result.record;
  };
  return navigator.locks ? await navigator.locks.request(`${offlineScopeKey(scope)}checkin`, checkin) : checkin();
}
export function markCachedCheckin(scope: OfflineScope, bookingId: string): void {
  cacheActivePins(scope, getOfflinePinCache(scope).map(p => p.bookingId === bookingId ? { ...p, isCheckedIn: true, checkedInAt: new Date().toISOString() } : p));
}
