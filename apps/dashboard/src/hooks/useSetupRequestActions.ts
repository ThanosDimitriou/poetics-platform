import { useState, useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Pod, SetupRequest } from '@/types/pod';
import { Experience } from '@/hooks/useExperiences';

interface UseSetupRequestActionsOptions {
  pods: Pod[];
  experiences: Experience[];
  operatorName: string;
  setupRequests: SetupRequest[];
  updatePod: (id: string, updates: Partial<Pod>) => Promise<void>;
  createRequest: (podId: string, guestName: string, experience: string, notes: string, requestedBy: string) => Promise<void>;
  acknowledgeRequest: (requestId: string, operatorName: string) => Promise<void>;
  completeRequest: (requestId: string, operatorName: string) => Promise<void>;
  cancelRequest: (requestId: string) => Promise<void>;
}

export function useSetupRequestActions({
  pods,
  experiences,
  operatorName,
  setupRequests,
  updatePod,
  createRequest,
  acknowledgeRequest,
  completeRequest,
  cancelRequest,
}: UseSetupRequestActionsOptions) {
  const { toast } = useToast();
  const [setupRequestPod, setSetupRequestPod] = useState<Pod | null>(null);
  const [setupDialogInitialData, setSetupDialogInitialData] = useState<{ guestName: string; experience: string } | null>(null);

  const handleRequestSetup = useCallback((pod: Pod, prefilledData?: { guestName: string; experience: string }) => {
    setSetupRequestPod(pod);
    setSetupDialogInitialData(prefilledData || null);
  }, []);

  const handleRequestSetupFromTimeslot = useCallback((podId: string, guestName: string, film: string) => {
    const pod = pods.find(p => p.id === podId);
    if (pod) {
      handleRequestSetup(pod, { guestName, experience: film });
    }
  }, [pods, handleRequestSetup]);

  const handleSubmitSetupRequest = useCallback(async (
    guestName: string,
    experience: string,
    notes: string
  ) => {
    if (!setupRequestPod) return;
    await createRequest(
      setupRequestPod.id,
      guestName,
      experience,
      notes,
      operatorName
    );
    toast({
      title: "📋 Setup Request Sent",
      description: `Request to set up ${guestName} at ${setupRequestPod.name}`,
    });
  }, [setupRequestPod, createRequest, operatorName, toast]);

  const handleAcknowledgeRequest = useCallback(async (requestId: string) => {
    await acknowledgeRequest(requestId, operatorName);
    toast({
      title: "👍 Request Acknowledged",
      description: "You've confirmed you're handling this setup",
    });
  }, [acknowledgeRequest, operatorName, toast]);

  const handleCompleteRequest = useCallback(async (requestId: string) => {
    const request = setupRequests.find(r => r.id === requestId);
    await completeRequest(requestId, operatorName);

    if (request) {
      const experience = experiences.find(e => e.name === request.experience);
      const totalSeconds = experience
        ? (experience.duration_minutes * 60 + experience.duration_seconds)
        : 0;

      const now = new Date();
      const updates: Partial<Pod> = {
        selected_experience: request.experience || undefined,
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

      updatePod(request.pod_id, updates);
    }

    toast({
      title: "✅ Setup Complete",
      description: "The guest has been seated and experience launched",
    });
  }, [completeRequest, operatorName, toast, setupRequests, experiences, updatePod]);

  const handleCancelRequest = useCallback(async (requestId: string) => {
    await cancelRequest(requestId);
    toast({
      title: "❌ Request Cancelled",
      description: "Setup request has been removed",
    });
  }, [cancelRequest, toast]);

  const closeSetupDialog = useCallback(() => {
    setSetupRequestPod(null);
    setSetupDialogInitialData(null);
  }, []);

  return {
    setupRequestPod,
    setupDialogInitialData,
    handleRequestSetup,
    handleRequestSetupFromTimeslot,
    handleSubmitSetupRequest,
    handleAcknowledgeRequest,
    handleCompleteRequest,
    handleCancelRequest,
    closeSetupDialog,
  };
}
