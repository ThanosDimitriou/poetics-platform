import { useCallback } from 'react';
import { useToast } from '@/hooks/use-toast';
import type { DeviceCommandDelivery } from '@/lib/deviceCommands';

/** Event-handler boundary: consume failures, and only confirm persisted outcomes. */
export function usePodActionFeedback() {
  const { toast } = useToast();
  return useCallback(async (
    action: () => Promise<DeviceCommandDelivery | void>,
    title?: string,
    description?: string,
  ) => {
    try {
      const result = await action();
      if (result && result.status === 'unpaired') {
        toast({ title: 'No headset paired', description: 'Any pod status change is manual only; no headset command was sent.' });
      } else if (title) {
        toast({ title, description });
      }
      return true;
    } catch (error) {
      toast({
        title: 'Action could not be completed',
        description: error instanceof Error ? error.message : 'The change could not be saved. Please try again.',
        variant: 'destructive',
      });
      return false;
    }
  }, [toast]);
}
