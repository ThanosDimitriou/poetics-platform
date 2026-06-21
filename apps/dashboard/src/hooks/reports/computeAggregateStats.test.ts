import { describe, it, expect } from 'vitest';
import { computeAggregateStats } from './computeAggregateStats';
import type { ReportData } from './types';
import {
  mockReportEvent,
  mockReportPod,
  mockReportReservation,
  mockReportAssignment,
  mockReportEventPod,
  mockReportBooking,
} from '@/test/fixtures';

function buildData(overrides: Partial<ReportData> = {}): ReportData {
  return {
    events: [],
    reservations: [],
    assignments: [],
    pods: [],
    blockedSlots: [],
    eventPods: [],
    customerBookings: [],
    ...overrides,
  };
}

describe('computeAggregateStats', () => {
  it('totalEvents counts series as 1 → 2 unique (standalone + series)', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', series_id: null, name: 'Standalone' }),
        mockReportEvent({ id: 'e2', series_id: 's1', series_name: 'Series 1', name: 'Day 1' }),
        mockReportEvent({ id: 'e3', series_id: 's1', series_name: 'Series 1', name: 'Day 2' }),
      ],
    });
    const stats = computeAggregateStats(data);
    expect(stats.totalEvents).toBe(2);
  });

  it('flat fee for 2-day series counted once (not twice)', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', series_id: 's1', is_flat_fee: true, flat_fee_amount: 100 }),
        mockReportEvent({ id: 'e2', series_id: 's1', is_flat_fee: true, flat_fee_amount: 100 }),
      ],
    });
    const stats = computeAggregateStats(data);
    expect(stats.totalFlatFeeRevenue).toBe(100);
  });

  it('standalone event with flat fee counted separately', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', series_id: null, is_flat_fee: true, flat_fee_amount: 50 }),
        mockReportEvent({ id: 'e2', series_id: null, is_flat_fee: true, flat_fee_amount: 75 }),
      ],
    });
    const stats = computeAggregateStats(data);
    expect(stats.totalFlatFeeRevenue).toBe(125);
  });

  it('totalRevenue = totalTicketRevenue + totalFlatFeeRevenue', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', default_ticket_price: 20, is_flat_fee: true, flat_fee_amount: 100 }),
      ],
      reservations: [mockReportReservation({ id: 'res-1', event_id: 'e1' })],
      assignments: [mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', ticket_price: null })],
      pods: [mockReportPod({ id: 'pod-1' })],
    });
    const stats = computeAggregateStats(data);
    expect(stats.totalTicketRevenue).toBe(20);
    expect(stats.totalFlatFeeRevenue).toBe(100);
    expect(stats.totalRevenue).toBe(120);
  });

  it('avgRevenuePerEvent = totalRevenue / uniqueEventCount', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', default_ticket_price: 20 }),
        mockReportEvent({ id: 'e2', default_ticket_price: 30 }),
      ],
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'e1' }),
        mockReportReservation({ id: 'res-2', event_id: 'e2' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', ticket_price: null }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-1', ticket_price: null }),
      ],
      pods: [mockReportPod({ id: 'pod-1' })],
    });
    const stats = computeAggregateStats(data);
    expect(stats.totalRevenue).toBe(50);
    expect(stats.totalEvents).toBe(2);
    expect(stats.avgRevenuePerEvent).toBe(25);
  });

  it('check-in rate denominator excludes waitlist event bookings', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', booking_mode: 'timeslot' }),
        mockReportEvent({ id: 'e2', booking_mode: 'waitlist' }),
      ],
      customerBookings: [
        mockReportBooking({ id: 'b1', event_id: 'e1', status: 'confirmed', checked_in_at: '2025-06-15T10:00:00Z' }),
        mockReportBooking({ id: 'b2', event_id: 'e1', status: 'confirmed', checked_in_at: null }),
        mockReportBooking({ id: 'b3', event_id: 'e2', status: 'confirmed', checked_in_at: '2025-06-15T11:00:00Z' }),
      ],
    });
    const stats = computeAggregateStats(data);
    // Only e1 bookings counted (2 confirmed, 1 checked-in)
    expect(stats.checkInRate).toBe(50);
  });

  it('noShowRate = 100 - checkInRate', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1' })],
      customerBookings: [
        mockReportBooking({ id: 'b1', event_id: 'e1', status: 'confirmed', checked_in_at: '2025-06-15T10:00:00Z' }),
        mockReportBooking({ id: 'b2', event_id: 'e1', status: 'confirmed', checked_in_at: null }),
      ],
    });
    const stats = computeAggregateStats(data);
    expect(stats.checkInRate).toBe(50);
    expect(stats.noShowRate).toBeCloseTo(50, 1);
  });

  it('experienceDistribution percentages sum to 100', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1' })],
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'e1', film: 'Alpha' }),
        mockReportReservation({ id: 'res-2', event_id: 'e1', film: 'Alpha' }),
        mockReportReservation({ id: 'res-3', event_id: 'e1', film: 'Beta' }),
        mockReportReservation({ id: 'res-4', event_id: 'e1', film: 'Gamma' }),
      ],
    });
    const stats = computeAggregateStats(data);
    const sum = stats.experienceDistribution.reduce((a, b) => a + b.percentage, 0);
    expect(sum).toBeCloseTo(100, 1);
  });

  it('empty experience name excluded from topExperiences', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1' })],
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'e1', film: '' }),
        mockReportReservation({ id: 'res-2', event_id: 'e1', film: '   ' }),
        mockReportReservation({ id: 'res-3', event_id: 'e1', film: 'Valid' }),
      ],
    });
    const stats = computeAggregateStats(data);
    expect(stats.topExperiences).toHaveLength(1);
    expect(stats.topExperiences[0].name).toBe('Valid');
  });

  it('pod with no events assigned: filtered out of podUtilization', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1', start_time: '09:00', end_time: '10:00', slot_duration_minutes: 60 })],
      pods: [
        mockReportPod({ id: 'pod-1', name: 'Pod A' }),
        mockReportPod({ id: 'pod-2', name: 'Pod B' }),
      ],
      eventPods: [mockReportEventPod({ event_id: 'e1', pod_id: 'pod-1' })],
    });
    const stats = computeAggregateStats(data);
    const podNames = stats.podUtilization.map(p => p.podName);
    expect(podNames).toContain('Pod A');
    expect(podNames).not.toContain('Pod B');
  });

  it('podUtilization entries sorted by utilizationPercent descending', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', start_time: '09:00', end_time: '10:00', slot_duration_minutes: 60 }),
        mockReportEvent({ id: 'e2', start_time: '09:00', end_time: '10:00', slot_duration_minutes: 60 }),
      ],
      pods: [
        mockReportPod({ id: 'pod-1', name: 'Pod A' }),
        mockReportPod({ id: 'pod-2', name: 'Pod B' }),
      ],
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'e1' }),
        mockReportReservation({ id: 'res-2', event_id: 'e2' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-2' }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-1' }),
      ],
    });
    const stats = computeAggregateStats(data);
    for (let i = 1; i < stats.podUtilization.length; i++) {
      expect(stats.podUtilization[i - 1].utilizationPercent)
        .toBeGreaterThanOrEqual(stats.podUtilization[i].utilizationPercent);
    }
  });

  it('experienceAvgPrice: avg = totalRevenue / bookings for that film', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1', default_ticket_price: 20 })],
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'e1', film: 'Skyward' }),
        mockReportReservation({ id: 'res-2', event_id: 'e1', film: 'Skyward' }),
        mockReportReservation({ id: 'res-3', event_id: 'e1', film: 'Deep' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', ticket_price: 30 }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-1', ticket_price: null }),
        mockReportAssignment({ reservation_id: 'res-3', pod_id: 'pod-1', ticket_price: null }),
      ],
      pods: [mockReportPod({ id: 'pod-1' })],
    });
    const stats = computeAggregateStats(data);
    const skyward = stats.experienceAvgPrice.find(e => e.name === 'Skyward');
    expect(skyward).toBeDefined();
    expect(skyward!.totalRevenue).toBe(50); // 30 + 20
    expect(skyward!.bookings).toBe(2);
    expect(skyward!.avgPrice).toBe(25);
  });

  it('trendData sorted by event_date ascending', () => {
    const data = buildData({
      events: [
        mockReportEvent({ id: 'e1', event_date: '2025-06-15', name: 'Late' }),
        mockReportEvent({ id: 'e2', event_date: '2025-06-10', name: 'Early' }),
        mockReportEvent({ id: 'e3', event_date: '2025-06-12', name: 'Middle' }),
      ],
    });
    const stats = computeAggregateStats(data);
    expect(stats.trendData.map(t => t.name)).toEqual(['Early', 'Middle', 'Late']);
  });

  it('eventComparisons waitlist event has checkInRate: null', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1', booking_mode: 'waitlist' })],
    });
    const stats = computeAggregateStats(data);
    expect(stats.eventComparisons[0].checkInRate).toBeNull();
  });

  it('eventComparisons timeslot event has numeric checkInRate', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1', booking_mode: 'timeslot' })],
      customerBookings: [
        mockReportBooking({ id: 'b1', event_id: 'e1', status: 'confirmed', checked_in_at: '2025-06-15T10:00:00Z' }),
      ],
    });
    const stats = computeAggregateStats(data);
    expect(stats.eventComparisons[0].checkInRate).toBeTypeOf('number');
    expect(stats.eventComparisons[0].checkInRate).toBe(100);
  });

  it('peakTimeslot is the timeslot with most assignments for that event', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1', start_time: '09:00', end_time: '10:00', slot_duration_minutes: 60 })],
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'e1' }),
        mockReportReservation({ id: 'res-2', event_id: 'e1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-1', timeslot: '09:00' }),
      ],
      pods: [mockReportPod({ id: 'pod-1' })],
    });
    const stats = computeAggregateStats(data);
    expect(stats.eventComparisons[0].peakTimeslot).toBe('09:00');
  });

  it('timeslotMaxCount = largest single-timeslot count across all assignments', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1', start_time: '09:00', end_time: '11:00', slot_duration_minutes: 60 })],
      reservations: [
        mockReportReservation({ id: 'res-1', event_id: 'e1' }),
        mockReportReservation({ id: 'res-2', event_id: 'e1' }),
        mockReportReservation({ id: 'res-3', event_id: 'e1' }),
      ],
      assignments: [
        mockReportAssignment({ reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-2', pod_id: 'pod-1', timeslot: '09:00' }),
        mockReportAssignment({ reservation_id: 'res-3', pod_id: 'pod-1', timeslot: '10:00' }),
      ],
      pods: [mockReportPod({ id: 'pod-1' })],
    });
    const stats = computeAggregateStats(data);
    expect(stats.timeslotMaxCount).toBe(2);
  });

  it('no events at all → totalEvents=0, avgRevenuePerEvent=0, no divide-by-zero', () => {
    const data = buildData();
    const stats = computeAggregateStats(data);
    expect(stats.totalEvents).toBe(0);
    expect(stats.avgRevenuePerEvent).toBe(0);
    expect(stats.totalRevenue).toBe(0);
  });

  it('no assignments → totalRevenue = totalFlatFeeRevenue only', () => {
    const data = buildData({
      events: [mockReportEvent({ id: 'e1', is_flat_fee: true, flat_fee_amount: 200 })],
    });
    const stats = computeAggregateStats(data);
    expect(stats.totalTicketRevenue).toBe(0);
    expect(stats.totalFlatFeeRevenue).toBe(200);
    expect(stats.totalRevenue).toBe(200);
  });
});
