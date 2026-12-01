import { useEffect, useRef, useCallback } from 'react';
import { Pod } from '@/types/pod';
import { TimeslotReservation } from '@/hooks/useTimeslots';
import type { PodDeviceInfo } from '@/hooks/usePodDevices';

// Telemetry newer than this is trusted as the live source of truth.
const TEL_FRESH_MS = 30_000;

function telemetryFresh(info: PodDeviceInfo | undefined | null): info is PodDeviceInfo {
  return !!info?.isOnline && !!info.telemetry
    && Date.now() - new Date(info.telemetry.heartbeat_at).getTime() < TEL_FRESH_MS;
}

interface Experience {
  id: string;
  name: string;
  duration_minutes: number;
  duration_seconds: number;
}

/**
 * Parse a timeslot string like "20:20-20:40" and return start/end as
 * { startH, startM, endH, endM } or null if unparseable.
 */
function parseTimeslot(timeslot: string) {
  const match = timeslot.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return {
    startH: parseInt(match[1], 10),
    startM: parseInt(match[2], 10),
    endH: parseInt(match[3], 10),
    endM: parseInt(match[4], 10),
  };
}

function timeToMinutes(h: number, m: number) {
  return h * 60 + m;
}

/**
 * Automatically assigns experiences to pods when a reservation's timeslot
 * becomes active (current time falls within the timeslot range).
 * 
 * It will only update a pod if:
 * - The pod doesn't already have the correct experience set
 * - The pod is currently idle (not already launched with something else)
 */
export function useAutoExperienceAssign({
  pods,
  reservations,
  experiences,
  operatorName,
  updatePod,
  deviceByPod,
  enabled = true,
}: {
  pods: Pod[];
  reservations: TimeslotReservation[];
  experiences: Experience[];
  operatorName: string;
  updatePod: (id: string, updates: Partial<Pod>) => void;
  deviceByPod?: Map<string, PodDeviceInfo>;
  enabled?: boolean;
}) {
  // Track which pod+timeslot combos we've already auto-assigned to avoid repeating
  const assignedRef = useRef<Set<string>>(new Set());
  // Keep a live ref to device telemetry so the memoized callback always sees the latest.
  const deviceRef = useRef<Map<string, PodDeviceInfo> | undefined>(deviceByPod);
  deviceRef.current = deviceByPod;

  const checkAndAssign = useCallback(() => {
    if (!enabled || pods.length === 0) return;

    const now = new Date();
    const currentMinutes = timeToMinutes(now.getHours(), now.getMinutes());

    // Build a map of pod -> currently active reservation (timeslot is live now)
    const activeByPod = new Map<string, { reservation: typeof reservations[0]; assignment: typeof reservations[0]['assignments'][0]; slotEnd: number }>();

    for (const reservation of reservations) {
      for (const assignment of reservation.assignments) {
        const parsed = parseTimeslot(assignment.timeslot);
        if (!parsed) continue;

        const slotStart = timeToMinutes(parsed.startH, parsed.startM);
        const slotEnd = timeToMinutes(parsed.endH, parsed.endM);

        if (currentMinutes >= slotStart && currentMinutes < slotEnd) {
          // This slot is live now — record it (last one wins if multiple, but shouldn't happen)
          activeByPod.set(assignment.pod_id, { reservation, assignment, slotEnd });
        }
      }
    }

    // --- Case A: Launch or replace with the currently-active reservation ---
    for (const [podId, { reservation, assignment, slotEnd }] of activeByPod) {
      const pod = pods.find(p => p.id === podId);
      if (!pod) continue;

      const assignKey = `${podId}:${assignment.timeslot}`;
      if (assignedRef.current.has(assignKey)) continue;

      // --- Kiosk pods are pure wake-driven ---
      // We never push a launch command or set "launched" intent for a kiosk pod.
      // Instead we only keep `selected_experience` synced to the active slot's
      // film so the heartbeat `kiosk` block (timeslot-first) tells the headset
      // what to auto-play on its next sleep→wake. The headset's telemetry then
      // drives the dashboard's playing state.
      if (pod.kiosk_mode) {
        if (pod.selected_experience !== reservation.film) {
          updatePod(podId, {
            selected_experience: reservation.film,
            updated_by: `auto-kiosk (${operatorName})`,
          });
          console.log(`[AutoAssign] kiosk-sync: ${pod.name} target → "${reservation.film}" (slot ${assignment.timeslot})`);
        }
        assignedRef.current.add(assignKey);
        continue;
      }

      // Device is the source of truth: if the headset already reports playing the
      // correct experience, never relaunch — regardless of the pods-row state.
      const info = deviceRef.current?.get(podId);
      if (telemetryFresh(info)) {
        const tel = info.telemetry!;
        const playingExp = tel.current_experience_id
          ? experiences.find(e => e.id === tel.current_experience_id)?.name
          : undefined;
        const deviceFilm = playingExp ?? pod.selected_experience;
        if ((tel.playback_state === 'playing' || tel.playback_state === 'loading')
          && deviceFilm === reservation.film) {
          assignedRef.current.add(assignKey);
          continue;
        }
      }

      // If pod is already running the correct experience, skip
      if (pod.launch_state === 'launched' && pod.selected_experience === reservation.film) {
        assignedRef.current.add(assignKey);
        continue;
      }

      // Respect a manual stop within this slot (survives page refresh).
      // If the pod is idle and a human (not "auto") last updated it at/after the
      // slot started, the operator intentionally stopped it — don't relaunch.
      if (pod.launch_state !== 'launched' && pod.updated_at && pod.updated_by && !/auto/i.test(pod.updated_by)) {
        const parsed = parseTimeslot(assignment.timeslot);
        if (parsed) {
          const slotStartDate = new Date(now);
          slotStartDate.setHours(parsed.startH, parsed.startM, 0, 0);
          if (new Date(pod.updated_at) >= slotStartDate) {
            assignedRef.current.add(assignKey);
            console.log(`[AutoAssign] Skipping ${pod.name} — manually stopped by ${pod.updated_by} during slot ${assignment.timeslot}`);
            continue;
          }
        }
      }

      // Launch (or replace if running something else)
      const reason = pod.launch_state === 'launched'
        ? `Replacing "${pod.selected_experience}" with "${reservation.film}"`
        : `Launching "${reservation.film}"`;

      const experience = experiences.find(e => e.name === reservation.film);
      const totalSeconds = experience
        ? (experience.duration_minutes * 60 + experience.duration_seconds)
        : 0;

      const updates: Partial<Pod> = {
        selected_experience: reservation.film,
        launch_state: 'launched',
        launched_at: now.toISOString(),
        launched_by: `auto (${operatorName})`,
        updated_by: `auto (${operatorName})`,
      };

      if (totalSeconds > 0) {
        updates.duration_minutes = experience!.duration_minutes;
        updates.eta_end_at = new Date(now.getTime() + totalSeconds * 1000).toISOString();
      } else {
        updates.duration_minutes = null;
        updates.eta_end_at = null;
      }

      updatePod(podId, updates);
      assignedRef.current.add(assignKey);

      console.log(`[AutoAssign] ${reason} on ${pod.name} for ${reservation.guest_name} (slot ${assignment.timeslot})`);
    }

    // --- Case B0: Device-wins reconciliation ---
    // If the headset is online and confirms it's idle/finished but the pods row
    // still says "launched", trust the device and reset the row so every view agrees.
    for (const pod of pods) {
      if (pod.launch_state !== 'launched') continue;
      const info = deviceRef.current?.get(pod.id);
      if (!telemetryFresh(info)) continue;
      const state = info.telemetry!.playback_state;
      if (state !== 'idle' && state !== 'finished') continue;
      // Skip if a launch was just issued — give the headset time to start.
      if (pod.launched_at && Date.now() - new Date(pod.launched_at).getTime() < 12_000) continue;

      const reconcileKey = `devsync:${pod.id}:${pod.launched_at ?? ''}`;
      if (assignedRef.current.has(reconcileKey)) continue;

      updatePod(pod.id, {
        selected_experience: '',
        launch_state: 'idle',
        launched_at: null,
        launched_by: null,
        duration_minutes: null,
        eta_end_at: null,
        updated_by: 'device-sync',
      });
      assignedRef.current.add(reconcileKey);
      console.log(`[AutoAssign] device-sync: ${pod.name} reset to idle — headset reports ${state}`);
    }

    // --- Case A2: Clear kiosk target once its slot is over ---
    // Kiosk pods carry no "launched" intent, so Case B never touches them. When a
    // kiosk pod has a `selected_experience` left over from a slot that is no longer
    // active, clear it so the heartbeat `kiosk` block falls back to the operator's
    // staged experience (or disabled). The headset's live playback is unaffected —
    // this only changes what it auto-plays on its NEXT wake.
    for (const pod of pods) {
      if (!pod.kiosk_mode) continue;
      if (activeByPod.has(pod.id)) continue;
      if (!pod.selected_experience) continue;

      const clearKey = `kiosk-clear:${pod.id}:${pod.selected_experience}`;
      if (assignedRef.current.has(clearKey)) continue;

      updatePod(pod.id, {
        selected_experience: '',
        updated_by: `auto-kiosk (${operatorName})`,
      });
      assignedRef.current.add(clearKey);
      console.log(`[AutoAssign] kiosk-clear: ${pod.name} target cleared — no active slot (falls back to staged)`);
    }

    // --- Case B: Stop pods that have spilled 5+ minutes past their slot ---
    for (const pod of pods) {
      if (pod.launch_state !== 'launched') continue;

      // Don't stop if there's a currently-active reservation for this pod
      if (activeByPod.has(pod.id)) continue;

      // Find the most recent PAST slot end for this pod
      let latestSlotEnd: number | null = null;
      for (const reservation of reservations) {
        for (const assignment of reservation.assignments) {
          if (assignment.pod_id !== pod.id) continue;
          const parsed = parseTimeslot(assignment.timeslot);
          if (!parsed) continue;
          const slotEnd = timeToMinutes(parsed.endH, parsed.endM);
          // Only consider slots that have already ended
          if (slotEnd > currentMinutes) continue;
          if (latestSlotEnd === null || slotEnd > latestSlotEnd) {
            latestSlotEnd = slotEnd;
          }
        }
      }

      // Also check eta_end_at as fallback
      if (latestSlotEnd === null && pod.eta_end_at) {
        const eta = new Date(pod.eta_end_at);
        latestSlotEnd = timeToMinutes(eta.getHours(), eta.getMinutes());
      }

      if (latestSlotEnd === null) continue;

      const spilloverMinutes = currentMinutes - latestSlotEnd;
      if (spilloverMinutes >= 5) {
        const stopKey = `stop:${pod.id}:${latestSlotEnd}`;
        if (assignedRef.current.has(stopKey)) continue;

        updatePod(pod.id, {
          selected_experience: '',
          launch_state: 'idle',
          launched_at: null,
          launched_by: null,
          duration_minutes: null,
          eta_end_at: null,
          updated_by: `auto-stop (${operatorName})`,
        });
        assignedRef.current.add(stopKey);

        console.log(`[AutoAssign] Stopped "${pod.selected_experience}" on ${pod.name} — ${spilloverMinutes}min past slot end`);
      }
    }
  }, [enabled, pods, reservations, experiences, operatorName, updatePod]);

  // Run check every 15 seconds
  useEffect(() => {
    if (!enabled) return;

    // Initial check
    checkAndAssign();

    const interval = setInterval(checkAndAssign, 15_000);
    return () => clearInterval(interval);
  }, [enabled, checkAndAssign]);

  // Clear tracking when reservations change (new event, etc.)
  useEffect(() => {
    assignedRef.current.clear();
  }, [reservations]);
}
