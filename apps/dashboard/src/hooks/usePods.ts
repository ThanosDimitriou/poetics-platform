import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { Pod, PodStatus } from '@/types/pod';
import { useToast } from '@/hooks/use-toast';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { useOrganizationId } from '@/hooks/useOrganization';
import { useOfflineQueue, useOfflineScope } from '@/hooks/useOfflineScope';
import { enqueueOfflineMutation, getOfflineQueue } from '@/lib/offlineQueue';
import { isNetworkFailure, NetworkUnavailableError } from '@/lib/networkFailure';

interface UsePodsOptions {
  onPodError?: (pod: Pod) => void;
}

async function fetchPodsFromDB(organizationId: string): Promise<Pod[]> {
  const { data, error } = await supabase
    .from('pods')
    .select('*')
    .eq('organization_id', organizationId)
    .order('sort_order', { ascending: true });

  if (error) throw error;
  return data as Pod[];
}

export function usePods(options: UsePodsOptions = {}) {
  const { onPodError } = options;
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const { toast } = useToast();
  const [isConnected, setIsConnected] = useState(navigator.onLine);
  const offlineScope = useOfflineScope();
  const offlineQueue = useOfflineQueue();
  const previousPodsRef = useRef<Map<string, PodStatus>>(new Map());
  const onPodErrorRef = useRef(onPodError);

  useEffect(() => {
    onPodErrorRef.current = onPodError;
  }, [onPodError]);

  const { data: serverPods, isLoading: loading, isSuccess, dataUpdatedAt } = useQuery({
    queryKey: ['pods', organizationId],
    queryFn: () => fetchPodsFromDB(organizationId!),
    enabled: !!organizationId,
    staleTime: 10_000,
    // Realtime patches this cache on every change; the poll is just a safety net
    // for missed events, so keep it slow and foreground-only.
    refetchInterval: 20_000,
    refetchIntervalInBackground: false,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true,
  });
  useEffect(() => { if (isSuccess && navigator.onLine) setIsConnected(true); }, [isSuccess, dataUpdatedAt]);
  const pods = useMemo(() => (serverPods || []).map(pod => {
    const edits = offlineQueue.filter(m => m.type === 'pod_update' && m.entityId === pod.id);
    return edits.reduce<Pod>((current, m) => m.type === 'pod_update' ? ({ ...current, ...m.payload }) : current, pod);
  }), [serverPods, offlineQueue]);

  // Check for error state transitions when pods data changes
  useEffect(() => {
    pods.forEach(pod => {
      const previousStatus = previousPodsRef.current.get(pod.id);
      if (pod.status === 'Error' && previousStatus !== 'Error' && onPodErrorRef.current) {
        onPodErrorRef.current(pod);
      }
      previousPodsRef.current.set(pod.id, pod.status);
    });
  }, [pods]);

  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['pods'] });
  }, [queryClient]);

  // Use shared realtime channel with payload-based cache patching
  useSharedRealtimeChannel([
    { table: 'pods', callback: (payload) => {
      setIsConnected(true);

      // For UPDATE events, patch the specific pod in cache to avoid a full refetch
      if (payload?.eventType === 'UPDATE' && payload.new) {
        const updatedPod = payload.new as unknown as Pod;
        queryClient.setQueryData<Pod[]>(['pods', organizationId], (old) => {
          if (!old) return old;
          const idx = old.findIndex(p => p.id === updatedPod.id);
          if (idx === -1) {
            queueMicrotask(() => invalidate());
            return old;
          }
          const patched = [...old];
          patched[idx] = { ...patched[idx], ...updatedPod };
          return patched;
        });
        return;
      }

      // For INSERT/DELETE, do a full refetch
      invalidate();
    }},
  ]);

  // Online/offline handlers
  useEffect(() => {
    const handleOnline = () => {
      setIsConnected(true);
    };
    const handleOffline = () => setIsConnected(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const updatePod = async (id: string, updates: Partial<Pod>) => {
    if (!organizationId) throw new Error('Select an organization before updating pods.');
    if (!navigator.onLine || getOfflineQueue(offlineScope).some(m => m.entityId === id)) {
      if (!offlineScope) throw new Error('Sign in before saving offline changes.');
      try {
        enqueueOfflineMutation(offlineScope, 'pod_update', id, updates);
      } catch (error) {
        const message = error instanceof Error && error.name !== 'ZodError' ? error.message : 'This action requires a connection and an empty pending queue.';
        toast({ title: 'Change not saved', description: message, variant: 'destructive' });
        throw new Error(message);
      }
      toast({ title: 'Saved on this station', description: 'Pending synchronization with the server.' });
      window.dispatchEvent(new Event('poetics:offline_retry'));
      return;
    }
    // Optimistic update via query cache
    const previous = queryClient.getQueryData<Pod[]>(['pods', organizationId]);
    queryClient.setQueryData<Pod[]>(['pods', organizationId], (old) =>
      (old || []).map(pod =>
        pod.id === id ? { ...pod, ...updates, updated_at: new Date().toISOString() } : pod
      )
    );

    const startedAt = performance.now();
    const updateKeys = Object.keys(updates).join(',');
    try {
      const { error, status } = await supabase.from('pods').update(updates).eq('id', id).eq('organization_id', organizationId).select('id').single();
      if (status >= 502 && status <= 504) throw new NetworkUnavailableError();
      if (error) throw error;

      const elapsedMs = Math.round(performance.now() - startedAt);
      const podName = pods.find(p => p.id === id)?.name ?? id;
      const tag = elapsedMs > 10_000 ? '🐢 SLOW' : elapsedMs > 2_000 ? '⚠️' : '⚡';
      console.info(
        `[perf] updatePod ${tag} ${elapsedMs}ms · pod="${podName}" · fields=[${updateKeys}]`
      );
      if (elapsedMs > 10_000) {
        console.warn(
          `[perf] updatePod exceeded 10s SLA (${elapsedMs}ms) for pod "${podName}"`
        );
      }
    } catch (error) {
      queryClient.setQueryData(['pods', organizationId], previous);
      if (offlineScope && isNetworkFailure(error)) {
        // A working LAN does not imply a working WAN. Only safe record edits
        // pass the queue schema; playback/control fields remain online-only.
        try {
          enqueueOfflineMutation(offlineScope, 'pod_update', id, updates);
          setIsConnected(false);
          toast({ title: 'Saved on this station', description: 'Server unreachable. Pending synchronization.' });
          return;
        } catch (storageError) {
          if (!(storageError instanceof Error) || storageError.name !== 'ZodError') throw storageError;
        }
      }
      const elapsedMs = Math.round(performance.now() - startedAt);
      console.error(`[perf] updatePod ❌ failed after ${elapsedMs}ms`, error);
      toast({ title: "Error", description: "Failed to update pod", variant: "destructive" });
      invalidate();
      throw error;
    }
  };

  // Compute the next sequential pod code (e.g. POD-001) within this org
  const getNextPodCode = useCallback(() => {
    const maxCodeNumber = pods.reduce((max, p) => {
      const match = p.pod_code?.match(/(\d+)\s*$/);
      const num = match ? parseInt(match[1], 10) : 0;
      return num > max ? num : max;
    }, 0);
    return `POD-${String(maxCodeNumber + 1).padStart(3, '0')}`;
  }, [pods]);

  interface AddPodDetails {
    pod_code?: string | null;
    headset_serial?: string | null;
    in_service_since?: string | null;
    health_status?: Pod['health_status'];
  }

  const addPod = async (name: string, details: AddPodDetails = {}) => {
    const sanitized = name.trim().slice(0, 100);
    if (!sanitized) return;

    const maxOrder = pods.length > 0 ? Math.max(...pods.map(p => p.sort_order)) + 1 : 0;

    try {
      const { error } = await supabase
        .from('pods')
        .insert({
          name: sanitized,
          sort_order: maxOrder,
          status: 'Inactive' as PodStatus,
          organization_id: organizationId,
          pod_code: details.pod_code !== undefined ? details.pod_code : getNextPodCode(),
          in_service_since: details.in_service_since !== undefined
            ? details.in_service_since
            : new Date().toISOString().slice(0, 10),
          headset_serial: details.headset_serial ?? null,
          health_status: details.health_status ?? null,
        });
      if (error) throw error;
      toast({ title: "Pod added", description: `${sanitized} has been created` });
      invalidate();
    } catch (error) {
      console.error('Error adding pod:', error);
      toast({ title: "Error", description: "Failed to add pod", variant: "destructive" });
    }
  };


  const deletePod = async (id: string) => {
    try {
      if (!organizationId) throw new Error('Select an organization first.');
      const { error } = await supabase.from('pods').delete().eq('id', id).eq('organization_id', organizationId);
      if (error) throw error;
      toast({ title: "Pod deleted", description: "Pod has been removed" });
      invalidate();
    } catch (error) {
      console.error('Error deleting pod:', error);
      toast({ title: "Error", description: "Failed to delete pod", variant: "destructive" });
    }
  };

  const reorderPod = async (podId: string, newIndex: number) => {
    const currentIndex = pods.findIndex(p => p.id === podId);
    if (currentIndex === -1 || currentIndex === newIndex) return;

    const reorderedPods = [...pods];
    const [movedPod] = reorderedPods.splice(currentIndex, 1);
    reorderedPods.splice(newIndex, 0, movedPod);

    const updates = reorderedPods.map((pod, index) => ({ id: pod.id, sort_order: index }));

    // Optimistic update
    queryClient.setQueryData<Pod[]>(['pods', organizationId], reorderedPods.map((pod, index) => ({ ...pod, sort_order: index })));

    try {
      const results = await Promise.all(
        updates.map(u =>
          supabase.from('pods').update({ sort_order: u.sort_order }).eq('id', u.id).eq('organization_id', organizationId!)
        )
      );
      const firstError = results.find(r => r.error)?.error;
      if (firstError) throw firstError;
    } catch (error) {
      console.error('Error reordering pods:', error);
      toast({ title: "Error", description: "Failed to reorder pods", variant: "destructive" });
      invalidate();
    }
  };

  const fetchPods = useCallback(() => invalidate(), [invalidate]);

  return {
    pods,
    loading,
    isConnected,
    hasPendingUpdates: offlineQueue.length > 0,
    updatePod,
    addPod,
    getNextPodCode,
    deletePod,
    reorderPod,
    refetch: fetchPods,
  };
}
