import { useCallback } from 'react';
import { Pod } from '@/types/pod';
import { Experience } from '@/hooks/useExperiences';
import { enqueueDeviceCommandForPod } from '@/lib/deviceCommands';
import { useOrganizationId } from '@/hooks/useOrganization';
import { useOfflineScope } from '@/hooks/useOfflineScope';
import { getOfflineQueue } from '@/lib/offlineQueue';

type UpdatePod = (id: string, updates: Partial<Pod>) => Promise<void>;

/**
 * Shared headset control primitives used by both the single-pod control card and
 * the bulk action bar. None of these toast — callers decide how to surface results
 * after awaiting durable persistence. Bulk callers must handle partial failures.
 */
export function usePodControlActions(operatorName: string, updatePod: UpdatePod) {
  const organizationId = useOrganizationId();
  const scope = useOfflineScope();
  const requireSyncedPod = useCallback((podId: string) => {
    if (getOfflineQueue(scope).some(m => m.entityId === podId)) throw new Error('Synchronize or review this pod’s pending changes before sending playback commands.');
  }, [scope]);
  const launch = useCallback(async (pod: Pod, exp: Experience, guestName = '') => {
    requireSyncedPod(pod.id);
    const totalSeconds = exp.duration_minutes * 60 + exp.duration_seconds;
    const now = new Date();
    const delivery = await enqueueDeviceCommandForPod(pod.id, 'launch', {
      experience_id: exp.id,
      experience_name: exp.name,
      video_file_name: exp.video_file_name ?? null,
      guest_name: guestName,
      duration_seconds: totalSeconds,
      // Per-pod subtitle preference travels with every launch so the headset
      // applies it at start. Disabled => no track; enabled => selected language,
      // or auto/default when no language is chosen.
      subtitles: {
        enabled: pod.subtitle_enabled,
        language: pod.subtitle_enabled ? (pod.subtitle_language || null) : null,
      },
    }, operatorName, organizationId);
    try {
      await updatePod(pod.id, {
        selected_experience: exp.name,
        launch_state: 'launched',
        launched_at: now.toISOString(),
        launched_by: operatorName,
        updated_by: operatorName,
        duration_minutes: totalSeconds > 0 ? exp.duration_minutes : null,
        eta_end_at: totalSeconds > 0 ? new Date(now.getTime() + totalSeconds * 1000).toISOString() : null,
      });
    } catch (error) {
      if (delivery.status === 'queued') throw new Error('Launch command queued, but pod status could not be saved. Check headset telemetry before retrying.');
      throw error;
    }
    return delivery;
  }, [operatorName, updatePod, organizationId, requireSyncedPod]);

  const stop = useCallback(async (pod: Pod) => {
    requireSyncedPod(pod.id);
    const delivery = await enqueueDeviceCommandForPod(pod.id, 'stop', {}, operatorName, organizationId);
    try {
      await updatePod(pod.id, {
        selected_experience: '',
        launch_state: 'idle',
        launched_at: null,
        launched_by: null,
        duration_minutes: null,
        eta_end_at: null,
        updated_by: operatorName,
      });
    } catch (error) {
      if (delivery.status === 'queued') throw new Error('Stop command queued, but pod status could not be saved. Check headset telemetry before retrying.');
      throw error;
    }
    return delivery;
  }, [operatorName, updatePod, organizationId, requireSyncedPod]);

  const pause = useCallback((pod: Pod) => {
    return enqueueDeviceCommandForPod(pod.id, 'pause', {}, operatorName, organizationId);
  }, [operatorName, organizationId]);

  const resume = useCallback((pod: Pod) => {
    return enqueueDeviceCommandForPod(pod.id, 'resume', {}, operatorName, organizationId);
  }, [operatorName, organizationId]);

  const setVolume = useCallback((pod: Pod, level: number) => {
    return enqueueDeviceCommandForPod(pod.id, 'set_volume', { level: level / 100 }, operatorName, organizationId);
  }, [operatorName, organizationId]);

  const setKiosk = useCallback((pod: Pod, enabled: boolean) => {
    return updatePod(pod.id, { kiosk_mode: enabled, updated_by: operatorName });
  }, [operatorName, updatePod]);

  const setStaged = useCallback((pod: Pod, experienceId: string | null) => {
    return updatePod(pod.id, { staged_experience_id: experienceId, updated_by: operatorName });
  }, [operatorName, updatePod]);

  /**
   * Persist the per-pod subtitle preference. There is no live runtime command —
   * the preference is folded into the next launch payload and the kiosk
   * heartbeat block, so it always applies on the next launch.
   */
  const setSubtitles = useCallback(
    (pod: Pod, opts: { enabled?: boolean; language?: string | null }) => {
      const enabled = opts.enabled ?? pod.subtitle_enabled;
      const language = enabled ? (opts.language ?? pod.subtitle_language ?? null) : null;
      return updatePod(pod.id, {
        subtitle_enabled: enabled,
        subtitle_language: language,
        updated_by: operatorName,
      });
    },
    [operatorName, updatePod],
  );

  return { launch, stop, pause, resume, setVolume, setKiosk, setStaged, setSubtitles };
}

export type PodControlActions = ReturnType<typeof usePodControlActions>;
