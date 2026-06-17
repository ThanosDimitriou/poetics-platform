import type { ReportEvent, ReportEventPod, ReportPod } from './types';

/** Calculate the number of timeslots per pod for a given event */
export function getSlotsPerPod(event: ReportEvent): number {
  const [sH, sM] = event.start_time.split(':').map(Number);
  const [eH, eM] = event.end_time.split(':').map(Number);
  let mins = (eH * 60 + eM) - (sH * 60 + sM);
  if (mins <= 0) mins += 1440;
  return Math.max(0, Math.floor(mins / event.slot_duration_minutes));
}

/** Get pod count for an event (uses event_pods if assigned, falls back to all pods) */
export function getEventPodCount(
  eventId: string,
  eventPods: ReportEventPod[],
  allPodsCount: number,
): number {
  const count = eventPods.filter(ep => ep.event_id === eventId).length;
  return count > 0 ? count : allPodsCount;
}

/** Get effective ticket price for an assignment */
export function getEffectivePrice(
  ticketPrice: number | null,
  eventDefaultPrice: number | null,
): number {
  return ticketPrice ?? eventDefaultPrice ?? 0;
}
