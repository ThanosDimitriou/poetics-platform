import { useEffect, useCallback } from 'react';
import { Pod } from '@/types/pod';
import type { PodDeviceInfo } from '@/hooks/usePodDevices';
import { useAutomaticPodUpdates } from '@/hooks/useAutomaticPodUpdates';

const TELEMETRY_FRESH_MS = 30_000;
const LAUNCH_GRACE_MS = 12_000;

/**
 * Reconcile launch intent only when fresh post-launch device telemetry confirms
 * idle/finished. The historical hook name is retained for callers; elapsed ETA
 * or loss of connectivity is not evidence that a headset has stopped.
 */
export function useAutoClearExpiredLaunch({
  pods,
  updatePod,
  deviceByPod,
  enabled = true,
}: {
  pods: Pod[];
  updatePod: (id: string, updates: Partial<Pod>) => Promise<void>;
  deviceByPod?: Map<string, PodDeviceInfo>;
  enabled?: boolean;
}) {
  const { completed: cleared, isBlocked, persist } = useAutomaticPodUpdates(updatePod);

  const checkAndClear = useCallback(() => {
    if (!enabled || !navigator.onLine) return;
    for (const pod of pods) {
      if (pod.launch_state !== 'launched' || isBlocked(pod.id)) continue;
      const info = deviceByPod?.get(pod.id);
      const telemetry = info?.telemetry;
      if (!info?.isOnline || !telemetry) continue;
      const heartbeatAt = Date.parse(telemetry.heartbeat_at);
      const age = Date.now() - heartbeatAt;
      if (!Number.isFinite(age) || age < 0 || age >= TELEMETRY_FRESH_MS) continue;
      if (telemetry.playback_state !== 'idle' && telemetry.playback_state !== 'finished') continue;
      // Presence can be newer than the last DB heartbeat. Never clear a session
      // while that fast path already confirms active/paused playback.
      if (['playing', 'loading', 'paused'].includes(info.livePlaybackState ?? '')) continue;
      const launchedAt = pod.launched_at ? Date.parse(pod.launched_at) : null;
      if (launchedAt !== null && (!Number.isFinite(launchedAt) || heartbeatAt < launchedAt + LAUNCH_GRACE_MS)) continue;

      const key = `device-sync:${pod.id}:${pod.launched_at ?? ''}:${pod.selected_experience ?? ''}`;
      if (cleared.has(key)) continue;
      persist(pod.id, key, {
        // Preserve the selected/staged experience, particularly the kiosk's
        // next-wake target. Reconciliation only clears the finished launch.
        launch_state: 'idle',
        launched_at: null,
        launched_by: null,
        duration_minutes: null,
        eta_end_at: null,
        updated_by: 'device-sync',
      }, `[AutoClear] ${pod.name}: cleared launch intent after headset reported ${telemetry.playback_state}`);
    }
  }, [enabled, pods, deviceByPod, cleared, isBlocked, persist]);

  useEffect(() => {
    if (!enabled) return;
    checkAndClear();
    const interval = setInterval(checkAndClear, 15_000);
    window.addEventListener('online', checkAndClear);
    return () => {
      clearInterval(interval);
      window.removeEventListener('online', checkAndClear);
    };
  }, [enabled, checkAndClear]);
}
