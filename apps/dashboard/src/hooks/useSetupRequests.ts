import { useCallback, useEffect, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export type SetupRequestStatus = 'pending' | 'acknowledged' | 'completed' | 'cancelled';

export interface SetupRequest {
  id: string;
  organization_id: string;
  pod_id: string;
  guest_name: string;
  experience: string;
  notes: string;
  status: SetupRequestStatus;
  requested_by: string;
  requested_at: string;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
}

async function fetchSetupRequests(organizationId: string) {
  const { data, error } = await supabase
    .from('setup_requests')
    .select('*')
    .eq('organization_id', organizationId)
    .in('status', ['pending', 'acknowledged'])
    .order('requested_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []) as SetupRequest[];
}

export function useSetupRequests(organizationId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['setup-requests', organizationId],
    queryFn: () => fetchSetupRequests(organizationId),
    enabled: organizationId.length > 0,
    staleTime: 5_000,
    refetchInterval: 10_000
  });

  const refetch = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['setup-requests', organizationId] });
  }, [organizationId, queryClient]);

  useEffect(() => {
    if (!organizationId) {
      return;
    }

    const channel = supabase
      .channel(`setup-requests-${organizationId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'setup_requests',
          filter: `organization_id=eq.${organizationId}`
        },
        () => {
          refetch();
        }
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(channel);
    };
  }, [organizationId, refetch]);

  const pendingCount = useMemo(() => (query.data ?? []).filter((request) => request.status === 'pending').length, [query.data]);

  const createRequest = useCallback(
    async (payload: { podId: string; guestName: string; experience: string; notes: string; requestedBy: string }) => {
      const { error } = await supabase.from('setup_requests').insert({
        organization_id: organizationId,
        pod_id: payload.podId,
        guest_name: payload.guestName.trim().slice(0, 100),
        experience: payload.experience.trim().slice(0, 100),
        notes: payload.notes.trim().slice(0, 1000),
        requested_by: payload.requestedBy.trim().slice(0, 120)
      });

      if (error) {
        throw error;
      }

      refetch();
    },
    [organizationId, refetch]
  );

  const updateStatus = useCallback(
    async (requestId: string, update: Partial<SetupRequest>) => {
      const { error } = await supabase.from('setup_requests').update(update).eq('id', requestId);
      if (error) {
        throw error;
      }
      refetch();
    },
    [refetch]
  );

  return {
    requests: query.data ?? [],
    isLoading: query.isLoading,
    pendingCount,
    createRequest,
    acknowledgeRequest: (requestId: string, operatorName: string) =>
      updateStatus(requestId, {
        status: 'acknowledged',
        acknowledged_by: operatorName,
        acknowledged_at: new Date().toISOString()
      }),
    completeRequest: (requestId: string, operatorName: string) =>
      updateStatus(requestId, {
        status: 'completed',
        completed_by: operatorName,
        completed_at: new Date().toISOString()
      }),
    cancelRequest: (requestId: string) =>
      updateStatus(requestId, {
        status: 'cancelled'
      })
  };
}