import { useCallback } from 'react';
import { Pod } from '@/types/pod';
import { Experience } from '@/hooks/useExperiences';
import { usePodControlActions } from '@/hooks/usePodControlActions';
import { usePodActionFeedback } from '@/hooks/usePodActionFeedback';

interface UsePodActionsOptions {
  pods: Pod[];
  experiences: Experience[];
  operatorName: string;
  updatePod: (id: string, updates: Partial<Pod>) => Promise<void>;
}

export function usePodActions({ pods, experiences, operatorName, updatePod }: UsePodActionsOptions) {
  const actions = usePodControlActions(operatorName, updatePod);
  const feedback = usePodActionFeedback();

  const handleUpdatePosition = useCallback((id: string, x: number, y: number) => {
    return feedback(() => updatePod(id, {
      x_position: x,
      y_position: y,
      updated_by: operatorName,
    }));
  }, [updatePod, operatorName, feedback]);

  const handleClearPod = useCallback((podId: string) => {
    const pod = pods.find(p => p.id === podId);
    if (!pod) return;
    return feedback(() => actions.stop(pod), 'Stop requested', 'Stop command queued; check headset telemetry for confirmation.');
  }, [pods, actions, feedback]);

  const handleLaunchFromTimeslot = useCallback((podId: string, guestName: string, film: string) => {
    const pod = pods.find(p => p.id === podId);
    if (!pod) return;

    return feedback(async () => {
      const experience = experiences.find(e => e.name === film);
      if (!experience) throw new Error('Select an available experience before launching.');
      return actions.launch(pod, experience, guestName);
    }, 'Launch requested', `${film} queued for ${pod.name}${guestName ? ` for ${guestName}` : ''}. Awaiting headset confirmation.`);
  }, [pods, experiences, actions, feedback]);

  return {
    handleUpdatePosition,
    handleClearPod,
    handleLaunchFromTimeslot,
  };
}
