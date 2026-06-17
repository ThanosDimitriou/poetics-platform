import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { useOrganizationId } from '@/hooks/useOrganization';

export function useEventExperiences(eventId?: string | null) {
  const organizationId = useOrganizationId();
  const queryClient = useQueryClient();

  const { data: assignedExperienceIds = [], isLoading } = useQuery({
    queryKey: ['event-experiences', eventId],
    queryFn: async () => {
      if (!eventId) return [];
      const { data, error } = await supabase
        .from('event_experiences')
        .select('experience_id')
        .eq('event_id', eventId);
      if (error) throw error;
      return (data || []).map(d => d.experience_id);
    },
    enabled: !!eventId,
    staleTime: 5000,
  });

  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['event-experiences', eventId] });
  }, [queryClient, eventId]);

  useSharedRealtimeChannel([
    { table: 'event_experiences', callback: invalidate },
  ]);

  const setEventExperiences = useCallback(async (targetEventId: string, experienceIds: string[]) => {
    // Delete existing
    await supabase
      .from('event_experiences')
      .delete()
      .eq('event_id', targetEventId);

    // Insert new (empty = all experiences available)
    if (experienceIds.length > 0) {
      const rows = experienceIds.map(eid => ({
        event_id: targetEventId,
        experience_id: eid,
        organization_id: organizationId,
      }));
      await supabase.from('event_experiences').insert(rows);
    }

    invalidate();
  }, [invalidate, organizationId]);

  return {
    assignedExperienceIds,
    loading: isLoading,
    setEventExperiences,
  };
}
