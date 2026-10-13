import { useCallback } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { useOrganizationId } from '@/hooks/useOrganization';

export interface Experience {
  id: string;
  name: string;
  sort_order: number;
  duration_minutes: number;
  duration_seconds: number;
  interactive: boolean;
  status: string;
  video_file_name: string | null;
  created_at: string;
}

export interface ExperienceInput {
  name: string;
  duration_minutes?: number;
  duration_seconds?: number;
  interactive?: boolean;
  status?: string;
  video_file_name?: string | null;
}

async function fetchExperiencesFromDB(organizationId: string): Promise<Experience[]> {
  const { data, error } = await supabase
    .from('experiences')
    .select('*')
    .eq('organization_id', organizationId)
    .order('sort_order', { ascending: true });

  if (error) {
    console.error('Error fetching experiences:', error);
    throw error;
  }
  return data || [];
}

export function useExperiences() {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();

  const { data: experiences = [], isLoading: loading } = useQuery({
    queryKey: ['experiences', organizationId],
    queryFn: () => fetchExperiencesFromDB(organizationId!),
    enabled: !!organizationId,
  });

  useSharedRealtimeChannel([
    { table: 'experiences', callback: () => queryClient.invalidateQueries({ queryKey: ['experiences'] }) },
  ]);

  const activeExperiences = experiences.filter(e => e.status === 'active');

  const addExperience = useCallback(async (input: ExperienceInput) => {
    const sanitized = input.name.trim().slice(0, 100);
    if (!sanitized) throw new Error('Experience name is required');

    const maxOrder = experiences.reduce((max, exp) => Math.max(max, exp.sort_order), 0);

    const { data, error } = await supabase
      .from('experiences')
      .insert({
        name: sanitized,
        sort_order: maxOrder + 1,
        duration_minutes: input.duration_minutes ?? 0,
        duration_seconds: input.duration_seconds ?? 0,
        interactive: input.interactive ?? false,
        status: input.status ?? 'active',
        video_file_name: input.video_file_name?.trim().slice(0, 200) || null,
        organization_id: organizationId,
      })
      .select()
      .single();

    if (error) {
      console.error('Error adding experience:', error);
      throw error;
    }

    queryClient.invalidateQueries({ queryKey: ['experiences'] });
    return data;
  }, [experiences, queryClient, organizationId]);

  const updateExperience = useCallback(async (id: string, updates: Partial<ExperienceInput>) => {
    if (!organizationId) throw new Error('Select an organization before editing experiences.');
    const { data, error } = await supabase
      .from('experiences')
      .update(updates)
      .eq('id', id)
      .eq('organization_id', organizationId)
      .select()
      .single();

    if (error) {
      console.error('Error updating experience:', error);
      throw error;
    }

    queryClient.invalidateQueries({ queryKey: ['experiences'] });
    return data;
  }, [queryClient, organizationId]);

  const deleteExperience = useCallback(async (id: string) => {
    if (!organizationId) throw new Error('Select an organization before deleting experiences.');
    const { error } = await supabase
      .from('experiences')
      .delete()
      .eq('id', id)
      .eq('organization_id', organizationId);

    if (error) {
      console.error('Error deleting experience:', error);
      throw error;
    }

    queryClient.invalidateQueries({ queryKey: ['experiences'] });
  }, [queryClient, organizationId]);

  return {
    experiences,
    activeExperiences,
    loading,
    addExperience,
    updateExperience,
    deleteExperience,
    refetch: () => queryClient.invalidateQueries({ queryKey: ['experiences'] }),
  };
}
