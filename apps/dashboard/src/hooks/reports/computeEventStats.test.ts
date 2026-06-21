import { describe, it, expect } from 'vitest';
import { computeEventStats } from './computeEventStats';
import type { ReportData } from './types';
import {
  mockReportEvent,
  mockReportPod,
  mockReportReservation,
  mockReportAssignment,
  mockReportBlockedSlot,
  mockReportEventPod,
  mockReportBooking,
} from '@/test/fixtures';

function buildReportData(overrides: Partial<ReportData> = {}): ReportData {
  const pods = [
    mockReportPod({ id: 'pod-1', name: 'Pod A' }),
    mockReportPod({ id: 'pod-2', name: 'Pod B' }),
  ];
  const event = mockReportEvent({
    id: 'event-1',
    start_time: '09:00',
    end_time: '10:30',
    slot_duration_minutes: 30,
    default_ticket_price: 20,
  });
  return {
    events: [event],
    reservations: [],
    assignments: [],
    pods,
    blockedSlots: [],
    eventPods: [],
    customerBookings: [],
    ...overrides,
  };
}

describe('computeEventStats', () => {
  it('reservations count = 4', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-2', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-3', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-4', event_id: 'event-1' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.reservations).toBe(4);
  });

  it('assignments count = 3', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-2', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-3', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-4', event_id: 'event-1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-2', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-3', pod_id: 'pod-1', timeslot: '09:30' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.assignments).toBe(3);
  });

  it('filledSlots = 3', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-2', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-3', event_id: 'event-1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-2', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-3', pod_id: 'pod-1', timeslot: '09:30' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.filledSlots).toBe(3);
  });

  it('totalSlots = 6 (3 slots × 2 pods)', () => {
    const data = buildReportData();
    const stats = computeEventStats(data, 'event-1');
    // 09:00–10:30 = 90 min / 30 min = 3 slots/pod × 2 pods = 6
    expect(stats.totalSlots).toBe(6);
  });

  it('occupancyRate = 50%', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-2', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-3', event_id: 'event-1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-2', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-3', pod_id: 'pod-1', timeslot: '09:30' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.occupancyRate).toBe(50);
  });

  it('blockedSlots count = 1', () => {
    const data = buildReportData({
      blockedSlots: [
        mockReportBlockedSlot({ event_id: 'event-1' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.blockedSlots).toBe(1);
  });

  it('revenue = 60 when all assignments use event default price (20)', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-2', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-3', event_id: 'event-1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00', ticket_price: null }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-2', timeslot: '09:00', ticket_price: null }),
        mockReportAssignment({ reservation_id: 'res-3', pod_id: 'pod-1', timeslot: '09:30', ticket_price: null }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.revenue).toBe(60);
  });

  it('assignment with explicit ticket_price=35 overrides event default', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00', ticket_price: 35 }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    // pod-1's contribution should be 35
    expect(stats.revenue).toBe(35);
    const podEntry = stats.revenueByPodData.find(p => p.pod === 'Pod A');
    expect(podEntry?.revenue).toBe(35);
  });

  it('checkInRate = 2/3 confirmed = ~66.67', () => {
    const data = buildReportData({
      customerBookings: [
        mockReportBooking({ id: 'b-1', event_id: 'event-1', status: 'confirmed', checked_in_at: '2025-06-15T10:00:00Z' }),
        mockReportBooking({ id: 'b-2', event_id: 'event-1', status: 'confirmed', checked_in_at: '2025-06-15T10:05:00Z' }),
        mockReportBooking({ id: 'b-3', event_id: 'event-1', status: 'confirmed', checked_in_at: null }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.checkInRate).toBeCloseTo(66.67, 1);
  });

  it('waitlist event: checkInRate is null', () => {
    const data = buildReportData({
      events: [mockReportEvent({ id: 'event-1', booking_mode: 'waitlist' })],
      customerBookings: [
        mockReportBooking({ id: 'b-1', event_id: 'event-1', status: 'confirmed', checked_in_at: '2025-06-15T10:00:00Z' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.checkInRate).toBeNull();
  });

  it('timeslot event with 0 confirmed bookings: checkInRate is 0', () => {
    const data = buildReportData({
      customerBookings: [
        mockReportBooking({ id: 'b-1', event_id: 'event-1', status: 'cancelled', checked_in_at: null }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.checkInRate).toBe(0);
  });

  it('unassigned reservation → guest list entry has pod="—", timeslot="—", price=0', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1', guest_name: 'Bob', film: 'Skyward' }),
      ],
      assignments: [],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.guestList).toHaveLength(1);
    expect(stats.guestList[0]).toMatchObject({
      guestName: 'Bob',
      pod: '—',
      timeslot: '—',
      price: 0,
      assigned: false,
    });
  });

  it('assigned reservation → correct pod name, timeslot, price', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1', guest_name: 'Charlie', film: 'Skyward' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:30', ticket_price: 25 }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.guestList).toHaveLength(1);
    expect(stats.guestList[0]).toMatchObject({
      guestName: 'Charlie',
      pod: 'Pod A',
      timeslot: '09:30',
      price: 25,
      assigned: true,
    });
  });

  it('topExperiences sorted by count descending', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1', film: 'Alpha' }),
        mockReportReservation({ id: 'res-2', event_id: 'event-1', film: 'Beta' }),
        mockReportReservation({ id: 'res-3', event_id: 'event-1', film: 'Alpha' }),
        mockReportReservation({ id: 'res-4', event_id: 'event-1', film: 'Gamma' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.topExperiences.map(e => e.name)).toEqual(['Alpha', 'Beta', 'Gamma']);
    expect(stats.topExperiences[0].count).toBe(2);
  });

  it('revenueByPodData sorted by revenue descending', () => {
    const data = buildReportData({
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-2', event_id: 'event-1' }),
        mockReportReservation({ id: 'res-3', event_id: 'event-1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00', ticket_price: 30 }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-2', timeslot: '09:00', ticket_price: 20 }),
        mockReportAssignment({ reservation_id: 'res-3', pod_id: 'pod-1', timeslot: '09:30', ticket_price: 10 }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.revenueByPodData[0].pod).toBe('Pod A');
    expect(stats.revenueByPodData[0].revenue).toBe(40);
    expect(stats.revenueByPodData[1].pod).toBe('Pod B');
    expect(stats.revenueByPodData[1].revenue).toBe(20);
  });

  it('event not found => totalSlots=0, occupancyRate=0 (no division by zero)', () => {
    const data = buildReportData();
    const stats = computeEventStats(data, 'nonexistent-event');
    expect(stats.totalSlots).toBe(0);
    expect(stats.occupancyRate).toBe(0);
    expect(stats.reservations).toBe(0);
    expect(stats.assignments).toBe(0);
  });

  it('blocked slots from other events are not counted', () => {
    const data = buildReportData({
      blockedSlots: [
        mockReportBlockedSlot({ event_id: 'event-2' }),
        mockReportBlockedSlot({ event_id: 'event-2' }),
      ],
    });
    const stats = computeEventStats(data, 'event-1');
    expect(stats.blockedSlots).toBe(0);
  });
});
