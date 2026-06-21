import { describe, it, expect } from 'vitest';
import { getSlotsPerPod, getEventPodCount, getEffectivePrice } from './computeHelpers';
import { mockReportEvent, mockReportEventPod, mockReportPod } from '@/test/fixtures';

describe('getSlotsPerPod', () => {
  it('normal day window (08:00–20:00, 30min slots) => 24', () => {
    const event = mockReportEvent({ start_time: '08:00', end_time: '20:00', slot_duration_minutes: 30 });
    expect(getSlotsPerPod(event)).toBe(24);
  });

  it('exact slot boundary (09:00–10:00, 60min slots) => 1', () => {
    const event = mockReportEvent({ start_time: '09:00', end_time: '10:00', slot_duration_minutes: 60 });
    expect(getSlotsPerPod(event)).toBe(1);
  });

  it('fractional remainder discarded (09:00–10:30, 60min slots) => 1', () => {
    const event = mockReportEvent({ start_time: '09:00', end_time: '10:30', slot_duration_minutes: 60 });
    expect(getSlotsPerPod(event)).toBe(1);
  });

  it('overnight wrap (22:00–02:00, 60min slots) => 4', () => {
    const event = mockReportEvent({ start_time: '22:00', end_time: '02:00', slot_duration_minutes: 60 });
    expect(getSlotsPerPod(event)).toBe(4);
  });

  it('same start and end time treated as overnight wrap => 48', () => {
    const event = mockReportEvent({ start_time: '09:00', end_time: '09:00', slot_duration_minutes: 30 });
    // Code treats mins<=0 as overnight: 1440 / 30 = 48
    expect(getSlotsPerPod(event)).toBe(48);
  });

  it('slot larger than window => 0', () => {
    const event = mockReportEvent({ start_time: '09:00', end_time: '10:00', slot_duration_minutes: 90 });
    expect(getSlotsPerPod(event)).toBe(0);
  });

  it('minimum slot 1 min (09:00–09:02, 1min slots) => 2', () => {
    const event = mockReportEvent({ start_time: '09:00', end_time: '09:02', slot_duration_minutes: 1 });
    expect(getSlotsPerPod(event)).toBe(2);
  });
});

describe('getEventPodCount', () => {
  it('3 pods assigned to event => 3', () => {
    const eventPods = [
      mockReportEventPod({ event_id: 'event-1', pod_id: 'pod-1' }),
      mockReportEventPod({ event_id: 'event-1', pod_id: 'pod-2' }),
      mockReportEventPod({ event_id: 'event-1', pod_id: 'pod-3' }),
    ];
    expect(getEventPodCount('event-1', eventPods, 10)).toBe(3);
  });

  it('no pods assigned => fallback to allPodsCount (10)', () => {
    const eventPods: ReturnType<typeof mockReportEventPod>[] = [];
    expect(getEventPodCount('event-1', eventPods, 10)).toBe(10);
  });

  it('entries from other events ignored', () => {
    const eventPods = [
      mockReportEventPod({ event_id: 'event-a', pod_id: 'pod-1' }),
      mockReportEventPod({ event_id: 'event-a', pod_id: 'pod-2' }),
      mockReportEventPod({ event_id: 'event-b', pod_id: 'pod-3' }),
    ];
    expect(getEventPodCount('event-a', eventPods, 5)).toBe(2);
  });
});

describe('getEffectivePrice', () => {
  it('assignment price set (25) overrides event default (20)', () => {
    expect(getEffectivePrice(25, 20)).toBe(25);
  });

  it('assignment null, default set (20)', () => {
    expect(getEffectivePrice(null, 20)).toBe(20);
  });

  it('both null => 0', () => {
    expect(getEffectivePrice(null, null)).toBe(0);
  });

  it('assignment price is 0 (zero is valid, not falsy)', () => {
    expect(getEffectivePrice(0, 20)).toBe(0);
  });
});
