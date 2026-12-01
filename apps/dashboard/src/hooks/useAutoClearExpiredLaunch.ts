import { useEffect, useRef, useCallback } from 'react';
import { Pod } from '@/types/pod';
import type { PodDeviceInfo } from '@/hooks/usePodDevices';

// Telemetry newer than this is trusted as the live source of truth.
const TEL_FRESH_MS = 30_000;
// Small grace past eta_end_at before clearing, to avoid clearing right at the
// boundary while a launch is still settling or a heartbeat is mid-flight.
const ETA_GRACE_MS = 30_000;
// The headset must have been offline (no presence / no heartbeat) for at least
// this long before we clear, so a brief drop while it reconnects doesn't wipe
// a session that's about to resume reporting.
const OFFLINE_MIN_MS = 60_000;
// A launched pod with NO scheduled end (count-up session) can never be confirmed
// once its headset goes dark, so clear it after the device has been offline this
// long. Without this it would show "Unverified" indefinitely (no eta to expire).
const NO_ETA_OFFLINE_CLEAR_MS = 300_000;

/** Milliseconds since the device last gave any sign of life (presence or heartbeat). */
function offlineDuration(info: PodDeviceInfo | undefined | null): number {
  if (!info) return Infinity;
  const lastSignal = Math.max(
    info.device.last_seen_at ? Date.parse(info.device.last_seen_at) : 0,
    info.telemetry ? Date.parse(info.telemetry.heartbeat_at) : 0,
  );
  return lastSignal > 0 ? Date.now() - lastSignal : Infinity;
}

function telemetryFresh(info: PodDeviceInfo | undefined | null): boolean {
  return !!info?.isOnline && !!info.telemetry
    && Date.now() - new Date(info.telemetry.heartbeat_at).getTime() < TEL_FRESH_MS;
}

/**
 * Safety cleanup that clears a pod's "launched" intent once its session's
 * `eta_end_at` has passed.
 *
 * Why this exists: when a pod is launched but its headset goes offline/stale,
 * the leftover `launch_state = 'launched'` can never be confirmed and the UI
 * resurrects it as a phantom "Unverified" overtime forever (see usePodPlayback).
 * Clearing it once the scheduled end time has passed returns the pod to idle.
 *
 * It deliberately runs independently of any active event/timeslot, because the
 * phantom most often appears on manually-launched pods with no booking.
 *
 * A genuinely overtime session — one whose headset is online and still actively
 * reporting playing/loading — is left alone. The device-wins reconciliation
 * (useAutoExperienceAssign Case B0) resets those once they go idle.
 */
export function useAutoClearExpiredLaunch({
  pods,
  updatePod,
  deviceByPod,
  enabled = true,
}: {
  pods: Pod[];
  updatePod: (id: string, updates: Partial<Pod>) => void;
  deviceByPod?: Map<string, PodDeviceInfo>;
  enabled?: boolean;
}) {
  // Track which (pod, eta) combos we've already cleared to avoid repeat writes.
  const clearedRef = useRef<Set<string>>(new Set());
  const deviceRef = useRef<Map<string, PodDeviceInfo> | undefined>(deviceByPod);
  deviceRef.current = deviceByPod;

  const checkAndClear = useCallback(() => {
    if (!enabled || pods.length === 0) return;

    for (const pod of pods) {
      if (pod.launch_state !== 'launched') continue;

      const info = deviceRef.current?.get(pod.id);
      // Use a plain boolean so `info` keeps its full type in the else branch
      // (the type-guard would otherwise narrow it to `undefined`).
      const fresh = telemetryFresh(info);

      // Decide whether this launch has become a phantom that should be cleared.
      // Two routes: (1) a scheduled session whose eta has passed, or (2) a
      // count-up session (no eta) whose headset has been offline long enough
      // that it can never be confirmed.
      let reason: 'eta' | 'offline' | null = null;
      if (pod.eta_end_at) {
        if (Date.now() >= new Date(pod.eta_end_at).getTime() + ETA_GRACE_MS) reason = 'eta';
      } else if (!fresh && offlineDuration(info) >= NO_ETA_OFFLINE_CLEAR_MS) {
        reason = 'offline';
      }
      if (!reason) continue;

      // Leave genuine overtime alone: if the headset is online and still actively
      // reporting playing/loading, this is a real session running long.
      if (fresh) {
        const state = info!.telemetry!.playback_state;
        if (state === 'playing' || state === 'loading') continue;
      } else if (reason === 'eta' && info && (info.isOnline || offlineDuration(info) < OFFLINE_MIN_MS)) {
        // Telemetry isn't fresh, but the device is still present (or only just
        // dropped). It may be mid-reconnect — wait until it's been offline long
        // enough before clearing, so we don't wipe a session that's resuming.
        continue;
      }

      const key = `${reason}-clear:${pod.id}:${pod.eta_end_at ?? pod.launched_at}`;
      if (clearedRef.current.has(key)) continue;

      updatePod(pod.id, {
        selected_experience: '',
        launch_state: 'idle',
        launched_at: null,
        launched_by: null,
        duration_minutes: null,
        eta_end_at: null,
        updated_by: 'auto-eta-clear',
      });
      clearedRef.current.add(key);
      console.log(`[AutoClear] ${reason}-clear: ${pod.name} reset to idle — unverified offline session`);
    }
  }, [enabled, pods, updatePod]);

  useEffect(() => {
    if (!enabled) return;
    checkAndClear();
    const interval = setInterval(checkAndClear, 15_000);
    return () => clearInterval(interval);
  }, [enabled, checkAndClear]);
}
