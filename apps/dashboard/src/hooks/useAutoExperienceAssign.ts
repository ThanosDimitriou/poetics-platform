import { useEffect, useCallback } from 'react';
import { Pod } from '@/types/pod';
import { TimeslotReservation } from '@/hooks/useTimeslots';
import type { PodDeviceInfo } from '@/hooks/usePodDevices';
import { useAutomaticPodUpdates } from '@/hooks/useAutomaticPodUpdates';

interface Experience {
  id: string;
  name: string;
  duration_minutes: number;
  duration_seconds: number;
}

function parseTimeslot(timeslot: string) {
  const match = timeslot.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  return {
    start: Number(match[1]) * 60 + Number(match[2]),
    end: Number(match[3]) * 60 + Number(match[4]),
  };
}

/**
 * Stage the active reservation's selection. This is not a playback scheduler:
 * normal headsets need an explicit durable launch command, while kiosk headsets
 * consume their selection on wake. A browser timer must never invent playback
 * timestamps or claim to stop a session when a slot ends.
 */
export function useAutoExperienceAssign({
  pods,
  reservations,
  operatorName,
  updatePod,
  deviceByPod,
  enabled = true,
}: {
  pods: Pod[];
  reservations: TimeslotReservation[];
  experiences: Experience[];
  operatorName: string;
  updatePod: (id: string, updates: Partial<Pod>) => Promise<void>;
  deviceByPod?: Map<string, PodDeviceInfo>;
  enabled?: boolean;
}) {
  const { completed: assigned, isBlocked, persist } = useAutomaticPodUpdates(updatePod, reservations);

  const checkAndAssign = useCallback(() => {
    if (!enabled || !navigator.onLine || pods.length === 0) return;
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    const activeByPod = new Map<string, { reservation: TimeslotReservation; timeslot: string; start: number }>();
    for (const reservation of reservations) {
      for (const assignment of reservation.assignments) {
        const slot = parseTimeslot(assignment.timeslot);
        if (slot && currentMinutes >= slot.start && currentMinutes < slot.end) {
          activeByPod.set(assignment.pod_id, { reservation, timeslot: assignment.timeslot, start: slot.start });
        }
      }
    }

    for (const pod of pods) {
      if (isBlocked(pod.id)) continue;
      const active = activeByPod.get(pod.id);
      if (!active) {
        // Only clear the kiosk's next-wake target. This does not stop its current
        // session, touch launch intent, or overwrite device playback telemetry.
        if (pod.kiosk_mode && pod.selected_experience) {
          persist(pod.id, `kiosk-clear:${pod.id}:${pod.selected_experience}`, {
            selected_experience: '',
            updated_by: `auto-kiosk (${operatorName})`,
          }, `[AutoAssign] ${pod.name}: cleared next-wake selection; playback unchanged`);
        }
        continue;
      }

      const { reservation, timeslot, start } = active;
      const key = `${pod.id}:${reservation.id}:${timeslot}:${reservation.film}`;
      if (assigned.has(key)) continue;

      if (!pod.kiosk_mode) {
        const info = deviceByPod?.get(pod.id);
        const playbackState = info?.telemetry?.playback_state;
        const liveState = info?.livePlaybackState;
        const deviceActive = [playbackState, liveState].some(state =>
          state === 'playing' || state === 'loading' || state === 'paused');
        // Preserve a session's selection even if telemetry is stale. Only the
        // reconciliation hook can clear launch intent after device confirmation.
        if (pod.launch_state === 'launched' || deviceActive) continue;

        // Keep an operator's manual stop/selection during this slot intact.
        if (pod.updated_at && pod.updated_by && !/auto|device-sync/i.test(pod.updated_by)) {
          const slotStart = new Date(now);
          slotStart.setHours(Math.floor(start / 60), start % 60, 0, 0);
          if (new Date(pod.updated_at) >= slotStart) {
            assigned.add(key);
            continue;
          }
        }
      }

      if (pod.selected_experience === reservation.film) {
        assigned.add(key);
        continue;
      }
      persist(pod.id, key, {
        selected_experience: reservation.film,
        updated_by: `${pod.kiosk_mode ? 'auto-kiosk' : 'auto-stage'} (${operatorName})`,
      }, `[AutoAssign] Staged "${reservation.film}" for ${pod.name} (slot ${timeslot}); no launch command sent`);
    }
  }, [enabled, pods, reservations, operatorName, deviceByPod, assigned, isBlocked, persist]);

  useEffect(() => {
    if (!enabled) return;
    checkAndAssign();
    const interval = setInterval(checkAndAssign, 15_000);
    window.addEventListener('online', checkAndAssign);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', checkAndAssign);
    };
  }, [enabled, checkAndAssign]);
}
