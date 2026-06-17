import type {
  ReportData, AggregateStats, ExperienceDistribution,
  PodUtilization, ExperienceAvgPrice, TrendPoint,
  TimeslotPopularity, EventComparison,
} from './types';
import { getSlotsPerPod, getEventPodCount, getEffectivePrice } from './computeHelpers';

export function computeAggregateStats(data: ReportData): AggregateStats {
  const { events, reservations, assignments, pods, eventPods, customerBookings } = data;
  const reservationMap = new Map(reservations.map(r => [r.id, r]));

  // --- Revenue ---
  let totalTicketRevenue = 0;
  assignments.forEach(a => {
    const res = reservationMap.get(a.reservation_id);
    if (res) {
      const evt = res.event_id ? events.find(e => e.id === res.event_id) : null;
      totalTicketRevenue += getEffectivePrice(a.ticket_price, evt?.default_ticket_price ?? null);
    }
  });

  // Flat fee revenue: sum unique flat_fee_amount per series (or per standalone event)
  const processedSeriesIds = new Set<string>();
  let totalFlatFeeRevenue = 0;
  events.forEach(evt => {
    if (evt.is_flat_fee && evt.flat_fee_amount != null && evt.flat_fee_amount > 0) {
      if (evt.series_id) {
        if (!processedSeriesIds.has(evt.series_id)) {
          processedSeriesIds.add(evt.series_id);
          totalFlatFeeRevenue += evt.flat_fee_amount;
        }
      } else {
        totalFlatFeeRevenue += evt.flat_fee_amount;
      }
    }
  });

  const totalRevenue = totalTicketRevenue + totalFlatFeeRevenue;

  // --- Check-in / No-show rates from customer_bookings (timeslot events only) ---
  // Waitlist/walk-in bookings are auto-checked-in, so exclude them from these metrics
  const timeslotEventIds = new Set(events.filter(e => e.booking_mode !== 'waitlist').map(e => e.id));
  const timeslotBookings = customerBookings.filter(b => timeslotEventIds.has(b.event_id) && b.status !== 'cancelled');
  const checkedIn = timeslotBookings.filter(b => b.checked_in_at !== null);
  const checkInRate = timeslotBookings.length > 0 ? (checkedIn.length / timeslotBookings.length) * 100 : 0;
  const noShowRate = timeslotBookings.length > 0 ? ((timeslotBookings.length - checkedIn.length) / timeslotBookings.length) * 100 : 0;

  // --- Top experiences (filter out empty names) ---
  const expCounts = new Map<string, number>();
  reservations.forEach(r => {
    if (r.film && r.film.trim() !== '') {
      expCounts.set(r.film, (expCounts.get(r.film) || 0) + 1);
    }
  });
  const topExperiences = Array.from(expCounts.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 10);

  // --- Experience distribution ---
  const totalBookings = reservations.length;
  const experienceDistribution: ExperienceDistribution[] = Array.from(expCounts.entries())
    .map(([name, count]) => ({ name, count, percentage: totalBookings > 0 ? (count / totalBookings) * 100 : 0 }))
    .sort((a, b) => b.count - a.count);

  // --- Pod utilization ---
  const podUtilMap = new Map<string, { assignments: number; totalSlots: number }>();
  pods.forEach(p => podUtilMap.set(p.id, { assignments: 0, totalSlots: 0 }));

  events.forEach(evt => {
    const slotsPerPod = getSlotsPerPod(evt);
    const assignedPodIds = eventPods.filter(ep => ep.event_id === evt.id).map(ep => ep.pod_id);
    const eventPodIds = assignedPodIds.length > 0 ? assignedPodIds : pods.map(p => p.id);
    eventPodIds.forEach(podId => {
      const entry = podUtilMap.get(podId);
      if (entry) entry.totalSlots += slotsPerPod;
      else podUtilMap.set(podId, { assignments: 0, totalSlots: slotsPerPod });
    });
  });

  assignments.forEach(a => {
    const entry = podUtilMap.get(a.pod_id);
    if (entry) entry.assignments += 1;
  });

  const podUtilization: PodUtilization[] = Array.from(podUtilMap.entries())
    .map(([podId, d]) => ({
      podName: pods.find(p => p.id === podId)?.name ?? podId,
      totalAssignments: d.assignments,
      totalSlots: d.totalSlots,
      utilizationPercent: d.totalSlots > 0 ? (d.assignments / d.totalSlots) * 100 : 0,
    }))
    .filter(p => p.totalSlots > 0)
    .sort((a, b) => b.utilizationPercent - a.utilizationPercent);

  // --- Experience avg price ---
  const expRevenue = new Map<string, { total: number; count: number }>();
  assignments.forEach(a => {
    const res = reservationMap.get(a.reservation_id);
    if (res) {
      const evt = res.event_id ? events.find(e => e.id === res.event_id) : null;
      const price = getEffectivePrice(a.ticket_price, evt?.default_ticket_price ?? null);
      const entry = expRevenue.get(res.film) || { total: 0, count: 0 };
      entry.total += price;
      entry.count += 1;
      expRevenue.set(res.film, entry);
    }
  });

  const experienceAvgPrice: ExperienceAvgPrice[] = Array.from(expRevenue.entries())
    .map(([name, d]) => ({ name, avgPrice: d.count > 0 ? d.total / d.count : 0, totalRevenue: d.total, bookings: d.count }))
    .sort((a, b) => b.totalRevenue - a.totalRevenue);

  // --- Trend data & event comparisons ---
  const sortedEvents = [...events].sort((a, b) => a.event_date.localeCompare(b.event_date));
  const trendData: TrendPoint[] = [];
  const eventComparisons: EventComparison[] = [];

  // Build per-event customer booking lookup
  const bookingsByEvent = new Map<string, typeof customerBookings>();
  customerBookings.forEach(b => {
    const arr = bookingsByEvent.get(b.event_id) || [];
    arr.push(b);
    bookingsByEvent.set(b.event_id, arr);
  });

  sortedEvents.forEach(evt => {
    const evtReservations = reservations.filter(r => r.event_id === evt.id);
    const resIds = new Set(evtReservations.map(r => r.id));
    const evtAssignments = assignments.filter(a => resIds.has(a.reservation_id));
    let evtRevenue = 0;
    evtAssignments.forEach(a => { evtRevenue += getEffectivePrice(a.ticket_price, evt.default_ticket_price); });

    const dateLabel = evt.event_date.slice(5);
    trendData.push({ name: evt.name, date: dateLabel, revenue: evtRevenue, reservations: evtReservations.length });

    const slotsPerPod = getSlotsPerPod(evt);
    const ePodCount = getEventPodCount(evt.id, eventPods, pods.length);
    const totalSlotsEvt = slotsPerPod * ePodCount;
    const occ = totalSlotsEvt > 0 ? (evtAssignments.length / totalSlotsEvt) * 100 : 0;

    // Check-in only relevant for timeslot events (waitlist auto-checks-in)
    const isTimeslotEvent = evt.booking_mode !== 'waitlist';
    const evtBookings = bookingsByEvent.get(evt.id) || [];
    const evtConfirmed = evtBookings.filter(b => b.status !== 'cancelled');
    const evtCheckedIn = evtConfirmed.filter(b => b.checked_in_at !== null);
    const evtCheckInRate = isTimeslotEvent && evtConfirmed.length > 0
      ? (evtCheckedIn.length / evtConfirmed.length) * 100
      : null; // null = not applicable (waitlist)

    // Peak timeslot for this event
    const slotCountsEvt = new Map<string, number>();
    evtAssignments.forEach(a => slotCountsEvt.set(a.timeslot, (slotCountsEvt.get(a.timeslot) || 0) + 1));
    let peakTimeslot: string | null = null;
    let peakCount = 0;
    slotCountsEvt.forEach((count, slot) => {
      if (count > peakCount) { peakCount = count; peakTimeslot = slot; }
    });

    eventComparisons.push({
      name: evt.name, date: dateLabel,
      reservations: evtReservations.length, assignments: evtAssignments.length,
      revenue: evtRevenue, occupancyRate: occ, checkInRate: evtCheckInRate,
      peakTimeslot,
      isFlatFee: evt.is_flat_fee,
      flatFeeAmount: evt.flat_fee_amount,
      bookingMode: evt.booking_mode,
    });
  });

  // --- Timeslot popularity ---
  const slotCounts = new Map<string, number>();
  assignments.forEach(a => slotCounts.set(a.timeslot, (slotCounts.get(a.timeslot) || 0) + 1));
  const timeslotPopularity: TimeslotPopularity[] = Array.from(slotCounts.entries())
    .map(([timeslot, count]) => ({ timeslot, count }))
    .sort((a, b) => a.timeslot.localeCompare(b.timeslot));
  const timeslotMaxCount = timeslotPopularity.reduce((max, s) => Math.max(max, s.count), 0);

  // Count unique events: a multi-day series counts as 1
  const seenSeriesIds = new Set<string>();
  let uniqueEventCount = 0;
  events.forEach(evt => {
    if (evt.series_id) {
      if (!seenSeriesIds.has(evt.series_id)) {
        seenSeriesIds.add(evt.series_id);
        uniqueEventCount++;
      }
    } else {
      uniqueEventCount++;
    }
  });
  const avgRevenuePerUniqueEvent = uniqueEventCount > 0 ? totalRevenue / uniqueEventCount : 0;

  return {
    totalEvents: uniqueEventCount,
    totalReservations: reservations.length,
    totalAssignments: assignments.length,
    totalRevenue,
    totalFlatFeeRevenue,
    totalTicketRevenue,
    avgRevenuePerEvent: avgRevenuePerUniqueEvent,
    checkInRate,
    noShowRate,
    topExperiences,
    experienceDistribution,
    podUtilization,
    experienceAvgPrice,
    trendData,
    timeslotPopularity,
    timeslotMaxCount,
    eventComparisons,
  };
}
