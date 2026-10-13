import { useCallback, useRef, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { SetupRequest, SetupRequestStatus } from '@/types/pod';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { useOrganizationId } from '@/hooks/useOrganization';
import { useOfflineQueue, useOfflineScope } from '@/hooks/useOfflineScope';
import { enqueueOfflineMutation, getOfflineQueue } from '@/lib/offlineQueue';
import { isNetworkFailure, NetworkUnavailableError } from '@/lib/networkFailure';

interface UseSetupRequestsOptions {
  onNewRequest?: (request: SetupRequest) => void;
}

export interface CompletedSetupInfo {
  podId: string;
  completedBy: string;
  completedAt: string;
}

type SetupRequestRow = Database['public']['Tables']['setup_requests']['Row'];

function mapRow(row: SetupRequestRow): SetupRequest {
  return {
    id: row.id,
    pod_id: row.pod_id,
    guest_name: row.guest_name,
    experience: row.experience || '',
    notes: row.notes || '',
    status: row.status as SetupRequestStatus,
    requested_by: row.requested_by,
    requested_at: row.requested_at,
    acknowledged_by: row.acknowledged_by,
    acknowledged_at: row.acknowledged_at,
    completed_by: row.completed_by,
    completed_at: row.completed_at,
    created_at: row.created_at,
  };
}

async function fetchActiveRequests(organizationId: string): Promise<SetupRequest[]> {
  const { data, error } = await supabase
    .from('setup_requests')
    .select('*')
    .eq('organization_id', organizationId)
    .in('status', ['pending', 'acknowledged'])
    .order('requested_at', { ascending: true });

  if (error) throw error;
  return (data || []).map(mapRow);
}

async function fetchCompletedRequests(organizationId: string): Promise<SetupRequest[]> {
  const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data, error } = await supabase
    .from('setup_requests')
    .select('*')
    .eq('organization_id', organizationId)
    .eq('status', 'completed')
    .gte('completed_at', twoHoursAgo)
    .order('completed_at', { ascending: false });

  if (error) throw error;
  return (data || []).map(mapRow);
}

export function useSetupRequests(options: UseSetupRequestsOptions = {}) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const scope = useOfflineScope();
  const queue = useOfflineQueue();
  const knownIdsRef = useRef<Set<string>>(new Set());
  const onNewRequestRef = useRef(options.onNewRequest);

  useEffect(() => {
    onNewRequestRef.current = options.onNewRequest;
  }, [options.onNewRequest]);

  const { data: serverRequests, isLoading: loading } = useQuery({
    queryKey: ['setup-requests-active', organizationId],
    queryFn: () => fetchActiveRequests(organizationId!),
    enabled: !!organizationId,
    staleTime: 5000,
    refetchInterval: 120000,
  });

  const { data: serverCompleted } = useQuery({
    queryKey: ['setup-requests-completed', organizationId],
    queryFn: () => fetchCompletedRequests(organizationId!),
    enabled: !!organizationId,
    staleTime: 5000,
    refetchInterval: 120000,
  });
  const projected = useMemo(() => (serverRequests || []).map(request => {
    return queue.reduce<SetupRequest>((current, mutation) => mutation.type === 'setup_request_status' && mutation.entityId === request.id
      ? { ...current, ...mutation.payload } : current, request);
  }), [serverRequests, queue]);
  const requests = useMemo(() => projected.filter(r => r.status === 'pending' || r.status === 'acknowledged'), [projected]);
  const completedRequests = useMemo(() => [...projected.filter(r => r.status === 'completed'), ...(serverCompleted || [])], [projected, serverCompleted]);

  // Detect new requests for notification
  useEffect(() => {
    requests.forEach(r => {
      if (!knownIdsRef.current.has(r.id) && onNewRequestRef.current) {
        onNewRequestRef.current(r);
      }
      knownIdsRef.current.add(r.id);
    });
  }, [requests]);

  const invalidateAll = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['setup-requests-active'] });
    queryClient.invalidateQueries({ queryKey: ['setup-requests-completed'] });
  }, [queryClient]);

  useSharedRealtimeChannel([
    { table: 'setup_requests', callback: invalidateAll },
  ]);

  const createRequest = useCallback(async (
    podId: string, guestName: string, experience: string, notes: string, requestedBy: string
  ) => {
    if (!organizationId || !navigator.onLine) throw new Error('Reconnect before creating a setup request.');
    const { error } = await supabase
      .from('setup_requests')
      .insert({
        pod_id: podId,
        guest_name: guestName.trim().slice(0, 100),
        experience: experience.trim().slice(0, 100),
        notes: notes.trim().slice(0, 1000),
        requested_by: requestedBy.trim().slice(0, 50),
        organization_id: organizationId,
      });

    if (error) throw error;
    invalidateAll();
  }, [invalidateAll, organizationId]);

  const updateStatus = useCallback(async (requestId: string, updates: Database['public']['Tables']['setup_requests']['Update']) => {
    if (!organizationId) throw new Error('Select an organization first.');
    if (!navigator.onLine || getOfflineQueue(scope).some(m => m.entityId === requestId)) {
      if (!scope) throw new Error('Sign in before saving offline changes.');
      enqueueOfflineMutation(scope, 'setup_request_status', requestId, updates);
      window.dispatchEvent(new Event('poetics:offline_retry'));
      return;
    }
    try {
      const { error, status } = await supabase.from('setup_requests').update(updates)
        .eq('organization_id', organizationId).eq('id', requestId).select('id').single();
      if (status >= 502 && status <= 504) throw new NetworkUnavailableError();
      if (error) throw error;
    } catch (error) {
      if (!scope || !isNetworkFailure(error)) throw error;
      enqueueOfflineMutation(scope, 'setup_request_status', requestId, updates);
      return;
    }
    invalidateAll();
  }, [organizationId, scope, invalidateAll]);

  const acknowledgeRequest = useCallback(async (requestId: string, operatorName: string) => {
    await updateStatus(requestId, {
        status: 'acknowledged',
        acknowledged_by: operatorName,
        acknowledged_at: new Date().toISOString(),
      });
  }, [updateStatus]);

  const completeRequest = useCallback(async (requestId: string, operatorName: string) => {
    await updateStatus(requestId, {
        status: 'completed',
        completed_by: operatorName,
        completed_at: new Date().toISOString(),
      });
  }, [updateStatus]);

  const cancelRequest = useCallback(async (requestId: string) => {
    await updateStatus(requestId, { status: 'cancelled' });
  }, [updateStatus]);

  const getRequestsForPod = useCallback((podId: string) => {
    return requests.filter(r => r.pod_id === podId);
  }, [requests]);

  const getCompletedSetupForPod = useCallback((podId: string): CompletedSetupInfo | null => {
    const completed = completedRequests.filter(r => r.pod_id === podId);
    if (completed.length === 0) return null;
    const mostRecent = completed[0];
    return {
      podId: mostRecent.pod_id,
      completedBy: mostRecent.completed_by || 'Unknown',
      completedAt: mostRecent.completed_at || mostRecent.created_at,
    };
  }, [completedRequests]);

  const pendingCount = useMemo(() => requests.filter(r => r.status === 'pending').length, [requests]);

  return {
    requests,
    completedRequests,
    loading,
    createRequest,
    acknowledgeRequest,
    completeRequest,
    cancelRequest,
    getRequestsForPod,
    getCompletedSetupForPod,
    pendingCount,
    refetch: invalidateAll,
  };
}
