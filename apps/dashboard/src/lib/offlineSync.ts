import { supabase } from '@/integrations/supabase/client';
import { cacheActivePins, markCachedCheckin, type OfflineMutation, type OfflinePinRecord, type OfflineScope } from './offlineQueue';
import { isNetworkFailure, NetworkUnavailableError } from './networkFailure';

export interface CheckinResult {
  success: boolean;
  already_checked_in: boolean;
  offline?: boolean;
  booking: { id: string; booking_code: string; guest_name: string; timeslot: string; experience: string; pod: string; event_name: string; event_date: string; checked_in_at: string };
}

export async function checkinBooking(scope: OfflineScope, parsed: { booking_id?: string; booking_code?: string; event_id?: string }): Promise<CheckinResult> {
  const { data, error } = await supabase.auth.getSession();
  if (error && isNetworkFailure(error)) throw new NetworkUnavailableError();
  if (error || !data.session || data.session.user.id !== scope.userId) throw new Error('Sign in again before synchronizing changes.');
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 15_000);
  try {
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/checkin-booking`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session.access_token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
    body: JSON.stringify({ ...parsed, organization_id: scope.organizationId }),
    signal: controller.signal,
  });
  if (response.status >= 502 && response.status <= 504) throw new NetworkUnavailableError();
  const result = await response.json();
  if (!response.ok || result.success !== true || !result.booking?.id) throw Object.assign(new Error(result.error || `Check-in failed (${response.status})`), { status: response.status });
  return result as CheckinResult;
  } finally { window.clearTimeout(timeout); }
}

export async function executeOfflineMutation(scope: OfflineScope, mutation: OfflineMutation, active = () => true, signal?: AbortSignal): Promise<boolean> {
  if (mutation.userId !== scope.userId || mutation.organizationId !== scope.organizationId) throw new Error('Offline change belongs to a different operator or organization.');
  const { data, error } = await supabase.auth.getSession();
  if (error && isNetworkFailure(error)) throw new NetworkUnavailableError();
  if (error || data.session?.user.id !== scope.userId || !active()) throw new Error('Session changed. Synchronization paused.');
  if (mutation.type === 'guest_checkin') {
    await checkinBooking(scope, mutation.payload);
    if (active()) markCachedCheckin(scope, mutation.entityId);
    return true;
  }
  // SELECT makes an RLS-filtered or deleted row a failure, not silent success.
  const request = mutation.type === 'pod_update'
    ? supabase.from('pods').update(mutation.payload).eq('organization_id', scope.organizationId).eq('id', mutation.entityId).select('id')
    : supabase.from('setup_requests').update(mutation.payload).eq('organization_id', scope.organizationId).eq('id', mutation.entityId).select('id');
  const result = await (signal ? request.abortSignal(signal) : request).single();
  if (result.error) throw new Error(result.error.message);
  if (!result.data) throw new Error('Record is unavailable or access has been revoked.');
  return true;
}

export async function refreshOfflinePins(scope: OfflineScope, active = () => true): Promise<void> {
  // Fetch a bounded UTC date window, then select today's bookings in EACH
  // event's configured venue zone (the operator/browser may be elsewhere).
  const date = new Date();
  const firstDate = new Date(date.getTime() - 24 * 3600_000).toISOString().slice(0, 10);
  const lastDate = new Date(date.getTime() + 24 * 3600_000).toISOString().slice(0, 10);
  const expiresAt = new Date(Date.now() + 8 * 3600_000).toISOString();
  const records: OfflinePinRecord[] = [];
  for (let offset = 0; ; offset += 500) {
    if (!active()) return;
    const { data, error } = await supabase.from('customer_bookings')
      .select('id, booking_code, guest_name, event_id, pod_id, timeslot, checked_in_at, status, timeslot_events!inner(event_date, name, organization_id, time_zone)')
      .eq('organization_id', scope.organizationId).eq('timeslot_events.organization_id', scope.organizationId)
      .gte('timeslot_events.event_date', firstDate).lte('timeslot_events.event_date', lastDate).in('status', ['confirmed', 'checked_in'])
      .order('id').range(offset, offset + 499);
    if (error) throw new Error(error.message);
    for (const row of data || []) {
      if (!/^\d{6}$/.test(row.booking_code)) continue;
      const timeZone = row.timeslot_events.time_zone;
      if (!timeZone) continue;
      try {
        const today = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
        if (row.timeslot_events.event_date !== today) continue;
      } catch { continue; }
      records.push({ bookingId: row.id, pin: row.booking_code, guestName: row.guest_name, eventId: row.event_id,
        podId: row.pod_id, timeslot: row.timeslot, eventName: row.timeslot_events.name, eventDate: row.timeslot_events.event_date, timeZone,
        isCheckedIn: !!row.checked_in_at || row.status === 'checked_in', checkedInAt: row.checked_in_at, expiresAt });
    }
    if ((data?.length ?? 0) < 500) break;
  }
  if (active()) cacheActivePins(scope, records);
}
