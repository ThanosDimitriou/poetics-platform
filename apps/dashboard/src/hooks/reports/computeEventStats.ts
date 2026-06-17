import type { ReportData } from './types';
import { getSlotsPerPod, getEventPodCount, getEffectivePrice } from './computeHelpers';

export function computeEventStats(data: ReportData, eventId: string) {
  const { events, reservations, assignments, blockedSlots, pods, eventPods, customerBookings } = data;

  const event = events.find(e => e.id === eventId);
  const eventReservations = reservations.filter(r => r.event_id === eventId);
  const reservationIds = new Set(eventReservations.map(r => r.id));
  const eventAssignments = assignments.filter(a => reservationIds.has(a.reservation_id));
  const eventBlocked = blockedSlots.filter(b => b.event_id === eventId);

  let revenue = 0;
  eventAssignments.forEach(a => {
    revenue += getEffectivePrice(a.ticket_price, event?.default_ticket_price ?? null);
  });

  // Experience breakdown
  const expCounts = new Map<string, number>();
  eventReservations.forEach(r => expCounts.set(r.film, (expCounts.get(r.film) || 0) + 1));

  // Revenue by pod
  const revenueByPod = new Map<string, number>();
  const assignmentsByPod = new Map<string, number>();
  eventAssignments.forEach(a => {
    const podName = pods.find(p => p.id === a.pod_id)?.name ?? a.pod_id;
    const price = getEffectivePrice(a.ticket_price, event?.default_ticket_price ?? null);
    revenueByPod.set(podName, (revenueByPod.get(podName) || 0) + price);
    assignmentsByPod.set(podName, (assignmentsByPod.get(podName) || 0) + 1);
  });

  const revenueByPodData = Array.from(revenueByPod.entries())
    .map(([pod, total]) => ({ pod, revenue: total, assignments: assignmentsByPod.get(pod) || 0 }))
    .sort((a, b) => b.revenue - a.revenue);

  // Occupancy
  let totalSlots = 0;
  if (event) {
    const slotsPerPod = getSlotsPerPod(event);
    const eventPodCount = getEventPodCount(eventId, eventPods, pods.length);
    totalSlots = slotsPerPod * eventPodCount;
  }
  const filledSlots = eventAssignments.length;
  const occupancyRate = totalSlots > 0 ? (filledSlots / totalSlots) * 100 : 0;

  // Check-in stats — only meaningful for timeslot events (waitlist auto-checks-in)
  const isTimeslotEvent = event?.booking_mode !== 'waitlist';
  const evtBookings = customerBookings.filter(b => b.event_id === eventId);
  const confirmed = evtBookings.filter(b => b.status !== 'cancelled');
  const checkedIn = confirmed.filter(b => b.checked_in_at !== null);
  const checkInRate = isTimeslotEvent && confirmed.length > 0
    ? (checkedIn.length / confirmed.length) * 100 : (isTimeslotEvent ? 0 : null);

  // Guest list
  const guestList = eventReservations.map(r => {
    const assignment = eventAssignments.find(a => a.reservation_id === r.id);
    const podName = assignment ? (pods.find(p => p.id === assignment.pod_id)?.name ?? '—') : '—';
    const price = assignment ? getEffectivePrice(assignment.ticket_price, event?.default_ticket_price ?? null) : 0;
    return {
      id: r.id,
      guestName: r.guest_name,
      experience: r.film,
      pod: podName,
      timeslot: assignment?.timeslot ?? '—',
      price,
      assigned: !!assignment,
    };
  });

  return {
    reservations: eventReservations.length,
    assignments: eventAssignments.length,
    blockedSlots: eventBlocked.length,
    revenue,
    occupancyRate,
    filledSlots,
    totalSlots,
    checkInRate,
    checkedInCount: isTimeslotEvent ? checkedIn.length : 0,
    confirmedCount: isTimeslotEvent ? confirmed.length : 0,
    revenueByPodData,
    guestList,
    topExperiences: Array.from(expCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count),
  };
}
