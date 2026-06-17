import { supabase } from '@/integrations/supabase/client';
import type { ReportData, ReportEvent, ReportReservation, ReportAssignment, ReportBlockedSlot, ReportCustomerBooking } from './types';

interface RangeQueryResult<T> {
  data: T[] | null;
  error: unknown | null;
}

interface RangeQueryBuilder<T> {
  range: (from: number, to: number) => PromiseLike<RangeQueryResult<T>>;
}

async function fetchAllRows<T>(
  queryFn: (from: number, to: number) => Promise<RangeQueryResult<T>>,
): Promise<T[]> {
  const PAGE_SIZE = 1000;
  const allRows: T[] = [];
  let offset = 0;
  let hasMore = true;

  while (hasMore) {
    const { data, error } = await queryFn(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    if (!data || data.length === 0) break;
    allRows.push(...data);
    hasMore = data.length === PAGE_SIZE;
    offset += PAGE_SIZE;
  }

  return allRows;
}

async function queryWithRange<T>(builder: RangeQueryBuilder<T>, from: number, to: number): Promise<RangeQueryResult<T>> {
  return builder.range(from, to);
}

export async function fetchReportData(organizationId: string): Promise<ReportData> {

  const [events, reservationsRaw, assignmentsRaw, pods, blockedRaw, eventPods, customerBookings] = await Promise.all([
    fetchAllRows<ReportEvent>((from, to) =>
      queryWithRange(
        supabase.from('timeslot_events')
          .select('id, name, event_date, start_time, end_time, status, slot_duration_minutes, default_ticket_price, series_id, series_name, is_flat_fee, flat_fee_amount, booking_mode')
          .eq('organization_id', organizationId)
          .order('event_date', { ascending: false }),
        from, to
      )
    ),
    fetchAllRows<ReportReservation>((from, to) =>
      queryWithRange(
        supabase.from('timeslot_reservations').select('id, guest_name, film, event_id').eq('organization_id', organizationId),
        from, to
      )
    ),
    fetchAllRows<ReportAssignment>((from, to) =>
      queryWithRange(
        supabase.from('timeslot_assignments').select('id, reservation_id, pod_id, timeslot, ticket_price').eq('organization_id', organizationId),
        from, to
      )
    ),
    (async () => {
      const r = await supabase.from('pods').select('id, name').eq('organization_id', organizationId).order('sort_order');
      if (r.error) throw r.error;
      return r.data as ReportData['pods'];
    })(),
    fetchAllRows<ReportBlockedSlot>((from, to) =>
      queryWithRange(
        supabase.from('timeslot_blocked_slots').select('id, pod_id, timeslot, event_id').eq('organization_id', organizationId),
        from, to
      )
    ),
    (async () => {
      const r = await supabase.from('event_pods').select('id, event_id, pod_id').eq('organization_id', organizationId);
      if (r.error) throw r.error;
      return r.data as ReportData['eventPods'];
    })(),
    fetchAllRows<ReportCustomerBooking>((from, to) =>
      queryWithRange(
        supabase.from('customer_bookings').select('id, event_id, guest_name, guest_email, status, checked_in_at, timeslot').eq('organization_id', organizationId),
        from, to
      )
    ),
  ]);

  const eventIds = new Set(events.map(e => e.id));
  const reservations = reservationsRaw.filter(r => r.event_id && eventIds.has(r.event_id));
  const validResIds = new Set(reservations.map(r => r.id));
  const assignments = assignmentsRaw.filter(a => validResIds.has(a.reservation_id));
  const blockedSlots = blockedRaw.filter(b => !b.event_id || eventIds.has(b.event_id));

  return { events, reservations, assignments, pods, blockedSlots, eventPods, customerBookings };
}
