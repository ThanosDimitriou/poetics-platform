import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/lib/supabase';

export interface PodSummary {
  id: string;
  organization_id: string;
  name: string;
  launch_state: string;
  selected_experience: string;
  kiosk_mode: boolean;
  subtitle_enabled: boolean;
  subtitle_language: string | null;
  launched_at: string | null;
  eta_end_at: string | null;
  created_at: string;
  updated_at: string;
}

async function fetchPods(organizationId: string): Promise<PodSummary[]> {
  const { data, error } = await supabase
    .from('pods')
    .select(
      'id, organization_id, name, launch_state, selected_experience, kiosk_mode, subtitle_enabled, subtitle_language, launched_at, eta_end_at, created_at, updated_at'
    )
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: true });

  if (error) {
    throw error;
  }

  return (data ?? []) as PodSummary[];
}

export function usePods(organizationId: string) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['pods', organizationId],
    queryFn: () => fetchPods(organizationId),
    enabled: organizationId.length > 0,
    staleTime: 5_000,
    refetchInterval: 10_000
  });

  const refetch = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['pods', organizationId] });
  }, [organizationId, queryClient]);

  return {
    pods: query.data ?? [],
    isLoading: query.isLoading,
    error: query.error,
    refetch,
    addPod: async (name: string) => {
      const trimmedName = name.trim().slice(0, 100);
      if (!trimmedName) {
        return;
      }

      const { error } = await supabase.from('pods').insert({
        organization_id: organizationId,
        name: trimmedName
      });

      if (error) {
        throw error;
      }

      refetch();
    },
    updatePod: async (podId: string, updates: Partial<PodSummary>) => {
      const { error } = await supabase.from('pods').update(updates).eq('id', podId);
      if (error) {
        throw error;
      }
      refetch();
    },
    deletePod: async (podId: string) => {
      const { error } = await supabase.from('pods').delete().eq('id', podId);
      if (error) {
        throw error;
      }
      refetch();
    }
  };
}