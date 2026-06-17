import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { Pod } from '@/types/pod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useOrganizationId } from '@/hooks/useOrganization';

/**
 * When event pods change, reassign timeslot_assignments (and customer_bookings)
 * from removed pods to available new pods for this event.
 */
async function reassignBookingsForEvent(
  supabase: SupabaseClient,
  eventId: string,
  newPodIds: string[],
  removedPodIds: string[]
) {
  // Get all reservations for this event
  const { data: reservations } = await supabase
    .from('timeslot_reservations')
    .select('id')
    .eq('event_id', eventId);
  if (!reservations || reservations.length === 0) return;

  const reservationIds = reservations.map(r => r.id);

  // Get assignments on removed pods for these reservations
  const { data: orphanedAssignments } = await supabase
    .from('timeslot_assignments')
    .select('*')
    .in('reservation_id', reservationIds)
    .in('pod_id', removedPodIds);
  if (!orphanedAssignments || orphanedAssignments.length === 0) return;

  // Get ALL existing assignments for new pods to know which slots are taken
  const { data: existingAssignments } = await supabase
    .from('timeslot_assignments')
    .select('pod_id, timeslot')
    .in('pod_id', newPodIds);
  const takenSlots = new Set(
    (existingAssignments || []).map(a => `${a.pod_id}::${a.timeslot}`)
  );

  // Also get blocked slots
  const { data: blockedSlots } = await supabase
    .from('timeslot_blocked_slots')
    .select('pod_id, timeslot')
    .eq('event_id', eventId)
    .in('pod_id', newPodIds);
  for (const b of blockedSlots || []) {
    takenSlots.add(`${b.pod_id}::${b.timeslot}`);
  }

  // Reassign each orphaned assignment
  for (const assignment of orphanedAssignments) {
    // Find a new pod that's free for this timeslot
    const availablePod = newPodIds.find(
      podId => !takenSlots.has(`${podId}::${assignment.timeslot}`)
    );

    if (availablePod) {
      // Update assignment
      await supabase
        .from('timeslot_assignments')
        .update({ pod_id: availablePod })
        .eq('id', assignment.id);

      // Update customer_booking if linked
      await supabase
        .from('customer_bookings')
        .update({ pod_id: availablePod })
        .eq('reservation_id', assignment.reservation_id);

      // Mark this slot as taken
      takenSlots.add(`${availablePod}::${assignment.timeslot}`);
    } else {
      console.warn(`No available pod for timeslot ${assignment.timeslot}, booking remains on removed pod`);
    }
  }
}
interface EventPod {
  id: string;
  event_id: string;
  pod_id: string;
  created_at: string;
}

async function fetchEventPods(eventId: string): Promise<EventPod[]> {
  const { data, error } = await supabase
    .from('event_pods')
    .select('*')
    .eq('event_id', eventId);

  if (error) {
    console.error('Error fetching event pods:', error);
    throw error;
  }
  return data || [];
}

export function useEventPods(eventId: string | undefined) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();

  const { data: eventPods = [], isLoading: loading } = useQuery({
    queryKey: ['event_pods', eventId],
    queryFn: () => fetchEventPods(eventId!),
    enabled: !!eventId,
    staleTime: 5000,
  });

  useSharedRealtimeChannel([
    {
      table: 'event_pods',
      callback: () => queryClient.invalidateQueries({ queryKey: ['event_pods'] }),
    },
  ]);

  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['event_pods'] });
  }, [queryClient]);

  const assignedPodIds = useMemo(() => eventPods.map((ep) => ep.pod_id), [eventPods]);

  /**
   * Returns pods filtered for this event.
   * If no event_pods rows exist, returns all pods (default = all).
   * Otherwise returns only the assigned pods.
   */
  const getFilteredPods = useCallback(
    (allPods: Pod[]): Pod[] => {
      if (!eventId || eventPods.length === 0) return allPods;
      return allPods.filter((p) => assignedPodIds.includes(p.id));
    },
    [eventId, eventPods, assignedPodIds]
  );

  const setEventPods = async (eventId: string, podIds: string[]) => {

    // Fetch current assignments before changing pods
    const { data: currentPods } = await supabase
      .from('event_pods')
      .select('pod_id')
      .eq('event_id', eventId);
    const oldPodIds = (currentPods || []).map(p => p.pod_id);

    // Delete existing assignments
    const { error: deleteError } = await supabase
      .from('event_pods')
      .delete()
      .eq('event_id', eventId);

    if (deleteError) {
      console.error('Error clearing event pods:', deleteError);
      return;
    }

    // Insert new assignments (empty array = all pods)
    if (podIds.length > 0) {
      const rows = podIds.map((pod_id) => ({ event_id: eventId, pod_id, organization_id: organizationId }));
      const { error: insertError } = await supabase
        .from('event_pods')
        .insert(rows);

      if (insertError) {
        console.error('Error setting event pods:', insertError);
        return;
      }
    }

    // Reassign bookings from removed pods to new pods
    if (podIds.length > 0 && oldPodIds.length > 0) {
      const removedPodIds = oldPodIds.filter(id => !podIds.includes(id));
      if (removedPodIds.length > 0) {
        await reassignBookingsForEvent(supabase, eventId, podIds, removedPodIds);
      }
    }

    invalidate();
  };

  return {
    eventPods,
    assignedPodIds,
    loading,
    getFilteredPods,
    setEventPods,
    /** True when no explicit assignment exists (all pods used) */
    isAllPods: eventPods.length === 0,
    podCount: eventPods.length,
  };
}
