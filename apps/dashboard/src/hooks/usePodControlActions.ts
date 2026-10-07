import { useCallback } from 'react';
import { Pod } from '@/types/pod';
import { Experience } from '@/hooks/useExperiences';
import { enqueueDeviceCommandForPod } from '@/lib/deviceCommands';

type UpdatePod = (id: string, updates: Partial<Pod>) => Promise<void>;

/**
 * Shared headset control primitives used by both the single-pod control card and
 * the bulk action bar. None of these toast — callers decide how to surface results
 * (single-pod toasts immediately; bulk actions show a single summary toast).
 */
export function usePodControlActions(operatorName: string, updatePod: UpdatePod) {
  const launch = useCallback((pod: Pod, exp: Experience) => {
    const totalSeconds = exp.duration_minutes * 60 + exp.duration_seconds;
    const now = new Date();
    void updatePod(pod.id, {
      selected_experience: exp.name,
      launch_state: 'launched',
      launched_at: now.toISOString(),
      launched_by: operatorName,
      updated_by: operatorName,
      duration_minutes: totalSeconds > 0 ? exp.duration_minutes : null,
      eta_end_at: totalSeconds > 0 ? new Date(now.getTime() + totalSeconds * 1000).toISOString() : null,
    });
    void enqueueDeviceCommandForPod(pod.id, 'launch', {
      experience_id: exp.id,
      experience_name: exp.name,
      video_file_name: exp.video_file_name ?? null,
      guest_name: '',
      duration_seconds: totalSeconds,
      // Per-pod subtitle preference travels with every launch so the headset
      // applies it at start. Disabled => no track; enabled => selected language,
      // or auto/default when no language is chosen.
      subtitles: {
        enabled: pod.subtitle_enabled,
        language: pod.subtitle_enabled ? (pod.subtitle_language || null) : null,
      },
    }, operatorName);
  }, [operatorName, updatePod]);

  const stop = useCallback((pod: Pod) => {
    void updatePod(pod.id, {
      selected_experience: '',
      launch_state: 'idle',
      launched_at: null,
      launched_by: null,
      duration_minutes: null,
      eta_end_at: null,
      updated_by: operatorName,
    });
    void enqueueDeviceCommandForPod(pod.id, 'stop', {}, operatorName);
  }, [operatorName, updatePod]);

  const pause = useCallback((pod: Pod) => {
    void enqueueDeviceCommandForPod(pod.id, 'pause', {}, operatorName);
  }, [operatorName]);

  const resume = useCallback((pod: Pod) => {
    void enqueueDeviceCommandForPod(pod.id, 'resume', {}, operatorName);
  }, [operatorName]);

  const setVolume = useCallback((pod: Pod, level: number) => {
    void enqueueDeviceCommandForPod(pod.id, 'set_volume', { level: level / 100 }, operatorName);
  }, [operatorName]);

  const setKiosk = useCallback((pod: Pod, enabled: boolean) => {
    void updatePod(pod.id, { kiosk_mode: enabled, updated_by: operatorName });
  }, [operatorName, updatePod]);

  const setStaged = useCallback((pod: Pod, experienceId: string | null) => {
    void updatePod(pod.id, { staged_experience_id: experienceId, updated_by: operatorName });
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
      void updatePod(pod.id, {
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
