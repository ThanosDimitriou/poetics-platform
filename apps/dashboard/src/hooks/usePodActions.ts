import { useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Pod } from '@/types/pod';
import { Experience } from '@/hooks/useExperiences';
import { enqueueDeviceCommandForPod } from '@/lib/deviceCommands';

interface UsePodActionsOptions {
  pods: Pod[];
  experiences: Experience[];
  operatorName: string;
  updatePod: (id: string, updates: Partial<Pod>) => Promise<void>;
}

export function usePodActions({ pods, experiences, operatorName, updatePod }: UsePodActionsOptions) {
  const { toast } = useToast();

  const handleUpdatePosition = useCallback((id: string, x: number, y: number) => {
    updatePod(id, {
      x_position: x,
      y_position: y,
      updated_by: operatorName,
    });
  }, [updatePod, operatorName]);

  const handleClearPod = useCallback((podId: string) => {
    updatePod(podId, {
      selected_experience: '',
      launch_state: 'idle',
      launched_at: null,
      launched_by: null,
      duration_minutes: null,
      eta_end_at: null,
      updated_by: operatorName,
    });
    void enqueueDeviceCommandForPod(podId, 'stop', {}, operatorName);
    toast({
      title: "🧹 Pod Cleared",
      description: "Pod status has been reset",
    });
  }, [updatePod, operatorName, toast]);

  const handleLaunchFromTimeslot = useCallback((podId: string, guestName: string, film: string) => {
    const pod = pods.find(p => p.id === podId);
    if (!pod) return;

    const experience = experiences.find(e => e.name === film);
    const totalSeconds = experience
      ? (experience.duration_minutes * 60 + experience.duration_seconds)
      : 0;

    const now = new Date();
    const updates: Partial<Pod> = {
      selected_experience: film,
      launch_state: 'launched',
      launched_at: now.toISOString(),
      launched_by: operatorName,
      updated_by: operatorName,
    };

    if (totalSeconds > 0) {
      updates.duration_minutes = experience!.duration_minutes;
      updates.eta_end_at = new Date(now.getTime() + totalSeconds * 1000).toISOString();
    } else {
      updates.duration_minutes = null;
      updates.eta_end_at = null;
    }

    updatePod(podId, updates);
    void enqueueDeviceCommandForPod(podId, 'launch', {
      experience_id: experience?.id ?? null,
      experience_name: film,
      video_file_name: experience?.video_file_name ?? null,
      guest_name: guestName,
      duration_seconds: totalSeconds,
    }, operatorName);
    toast({
      title: "🚀 Experience Launched",
      description: `${film} launched on ${pod.name}${guestName ? ` for ${guestName}` : ''}`,
    });
  }, [pods, experiences, updatePod, operatorName, toast]);

  return {
    handleUpdatePosition,
    handleClearPod,
    handleLaunchFromTimeslot,
  };
}
