import { useState, useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import { Pod, SetupRequest } from '@/types/pod';
import { Experience } from '@/hooks/useExperiences';
import { usePodActionFeedback } from '@/hooks/usePodActionFeedback';
import { useOfflineScope } from '@/hooks/useOfflineScope';
import { getOfflineQueue } from '@/lib/offlineQueue';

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
  operatorName,
  createRequest,
  acknowledgeRequest,
  completeRequest,
  cancelRequest,
}: UseSetupRequestActionsOptions) {
  const { toast } = useToast();
  const feedback = usePodActionFeedback();
  const scope = useOfflineScope();
  const saveStatus = useCallback((requestId: string, action: () => Promise<void>, title: string, description: string) => feedback(async () => {
    await action();
    const pending = getOfflineQueue(scope).some(m => m.entityId === requestId);
    toast({ title: pending ? 'Setup change saved on this station' : title,
      description: pending ? 'Pending server synchronization. No headset launch was sent.' : description });
  }), [feedback, scope, toast]);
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
    try {
      await createRequest(
        setupRequestPod.id,
        guestName,
        experience,
        notes,
        operatorName
      );
    } catch (error) {
      toast({ title: 'Setup request could not be saved', variant: 'destructive' });
      // The dialog awaits this handler and keeps its draft when submission fails.
      throw error;
    }
    toast({
      title: navigator.onLine ? '📋 Setup Request Saved' : 'Setup request saved offline',
      description: navigator.onLine ? `Request to set up ${guestName} at ${setupRequestPod.name}` : 'Pending sync when connected. Station managers have not received it yet.',
    });
  }, [setupRequestPod, createRequest, operatorName, toast]);

  const handleAcknowledgeRequest = useCallback(async (requestId: string) => {
    await saveStatus(requestId, () => acknowledgeRequest(requestId, operatorName),
      '👍 Request Acknowledged', "You've confirmed you're handling this setup");
  }, [acknowledgeRequest, operatorName, saveStatus]);

  const handleCompleteRequest = useCallback(async (requestId: string) => {
    await saveStatus(requestId, () => completeRequest(requestId, operatorName),
      '✅ Setup marked complete', 'Setup request completed. No headset launch was sent.');
  }, [completeRequest, operatorName, saveStatus]);

  const handleCancelRequest = useCallback(async (requestId: string) => {
    await saveStatus(requestId, () => cancelRequest(requestId),
      '❌ Request Cancelled', 'Setup request has been removed');
  }, [cancelRequest, saveStatus]);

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
