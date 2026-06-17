import { useState, useCallback, useRef, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { useOrganizationId } from '@/hooks/useOrganization';

export interface TimeslotConfig {
  id?: string;
  startTime: string;
  endTime: string;
  slotDurationMinutes: number;
  defaultTicketPrice: number;
}

export interface TimeslotReservation {
  id: string;
  guest_name: string;
  film: string;
  event_id: string | null;
  created_at: string;
  assignments: TimeslotAssignment[];
}

export interface TimeslotAssignment {
  id: string;
  reservation_id: string;
  pod_id: string;
  timeslot: string;
  ticket_price: number | null;
}

export interface BlockedSlot {
  id: string;
  pod_id: string;
  timeslot: string;
  event_id: string | null;
}

async function fetchReservationsForEvent(eventId: string): Promise<TimeslotReservation[]> {
  const { data: reservationsData, error: resError } = await supabase
    .from('timeslot_reservations')
    .select('*')
    .eq('event_id', eventId)
    .order('created_at', { ascending: true });

  if (resError) throw resError;

  const reservationIds = (reservationsData || []).map(r => r.id);
  let relevantAssignments: TimeslotAssignment[] = [];
  if (reservationIds.length > 0) {
    const { data: assignmentsData, error: assignError } = await supabase
      .from('timeslot_assignments')
      .select('*')
      .in('reservation_id', reservationIds);

    if (assignError) throw assignError;
    relevantAssignments = assignmentsData || [];
  }

  return (reservationsData || []).map(res => ({
    ...res,
    assignments: relevantAssignments.filter(a => a.reservation_id === res.id),
  }));
}

async function fetchBlockedSlotsForEvent(eventId: string): Promise<BlockedSlot[]> {
  const { data, error } = await supabase
    .from('timeslot_blocked_slots')
    .select('*')
    .eq('event_id', eventId);

  if (error) throw error;
  return data || [];
}

export function useTimeslots(eventId?: string | null) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const [optimisticReservations, setOptimisticReservations] = useState<TimeslotReservation[] | null>(null);

  const { data: reservationsData = [], isLoading: resLoading } = useQuery({
    queryKey: ['timeslot-reservations', eventId],
    queryFn: () => fetchReservationsForEvent(eventId!),
    enabled: !!eventId,
    // Uses global QueryClient defaults (staleTime: 30s, refetchInterval: 120s)
  });

  const { data: blockedSlots = [], isLoading: blockedLoading } = useQuery({
    queryKey: ['timeslot-blocked-slots', eventId],
    queryFn: () => fetchBlockedSlotsForEvent(eventId!),
    enabled: !!eventId,
    // Uses global QueryClient defaults
  });

  // Clear optimistic state when real data arrives
  useEffect(() => {
    setOptimisticReservations(null);
  }, [reservationsData]);

  const reservations = optimisticReservations ?? reservationsData;
  const loading = resLoading || blockedLoading;

  const invalidateReservations = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['timeslot-reservations', eventId] });
  }, [queryClient, eventId]);

  const invalidateBlocked = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['timeslot-blocked-slots', eventId] });
  }, [queryClient, eventId]);

  const invalidateAll = useCallback(() => {
    invalidateReservations();
    invalidateBlocked();
  }, [invalidateReservations, invalidateBlocked]);

  useSharedRealtimeChannel([
    { table: 'timeslot_reservations', callback: (payload) => {
      if (payload?.eventType === 'UPDATE' && payload.new) {
        const updated = payload.new as Record<string, unknown>;
        // Only patch if it belongs to this event
        if (updated.event_id === eventId) {
          queryClient.setQueryData<TimeslotReservation[]>(
            ['timeslot-reservations', eventId],
            (old) => {
              if (!old) return old;
              const idx = old.findIndex(r => r.id === updated.id);
              if (idx === -1) return old;
              const patched = [...old];
              patched[idx] = { ...patched[idx], ...updated, assignments: patched[idx].assignments };
              return patched;
            }
          );
          return;
        }
      }
      invalidateReservations();
    }},
    { table: 'timeslot_assignments', callback: (payload) => {
      if (payload?.eventType === 'INSERT' && payload.new) {
        const newAssign = payload.new as unknown as TimeslotAssignment;
        queryClient.setQueryData<TimeslotReservation[]>(
          ['timeslot-reservations', eventId],
          (old) => {
            if (!old) return old;
            return old.map(r =>
              r.id === newAssign.reservation_id
                ? { ...r, assignments: [...r.assignments.filter(a => a.id !== newAssign.id), newAssign] }
                : r
            );
          }
        );
        return;
      }
      if (payload?.eventType === 'DELETE' && payload.old) {
        const deleted = payload.old as Record<string, unknown>;
        queryClient.setQueryData<TimeslotReservation[]>(
          ['timeslot-reservations', eventId],
          (old) => {
            if (!old) return old;
            return old.map(r => ({
              ...r,
              assignments: r.assignments.filter(a => a.id !== deleted.id),
            }));
          }
        );
        return;
      }
      if (payload?.eventType === 'UPDATE' && payload.new) {
        const updated = payload.new as unknown as TimeslotAssignment;
        queryClient.setQueryData<TimeslotReservation[]>(
          ['timeslot-reservations', eventId],
          (old) => {
            if (!old) return old;
            return old.map(r => ({
              ...r,
              assignments: r.assignments.map(a => a.id === updated.id ? { ...a, ...updated } : a),
            }));
          }
        );
        return;
      }
      invalidateReservations();
    }},
    { table: 'timeslot_blocked_slots', callback: (payload) => {
      if (payload?.eventType === 'INSERT' && payload.new) {
        const newBlock = payload.new as unknown as BlockedSlot;
        if (newBlock.event_id === eventId) {
          queryClient.setQueryData<BlockedSlot[]>(
            ['timeslot-blocked-slots', eventId],
            (old) => old ? [...old, newBlock] : [newBlock]
          );
          return;
        }
      }
      if (payload?.eventType === 'DELETE' && payload.old) {
        const deleted = payload.old as Record<string, unknown>;
        queryClient.setQueryData<BlockedSlot[]>(
          ['timeslot-blocked-slots', eventId],
          (old) => old ? old.filter(b => b.id !== deleted.id) : old
        );
        return;
      }
      invalidateBlocked();
    }},
  ]);

  const addReservation = async (guestName: string, film: string) => {
    if (!eventId) return null;
    const { data, error } = await supabase
      .from('timeslot_reservations')
      .insert({ guest_name: guestName, film, event_id: eventId, organization_id: organizationId })
      .select()
      .single();

    if (error) {
      console.error('Error adding reservation:', error);
      return null;
    }
    invalidateReservations();
    return data;
  };

  const updateReservation = async (id: string, updates: { guest_name?: string; film?: string }) => {
    const { error } = await supabase
      .from('timeslot_reservations')
      .update(updates)
      .eq('id', id);

    if (error) {
      console.error('Error updating reservation:', error);
      return;
    }
    invalidateReservations();
  };

  const deleteReservation = async (id: string) => {
    const { error } = await supabase
      .from('timeslot_reservations')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Error deleting reservation:', error);
      return;
    }
    invalidateReservations();
  };

  const setTimeslotAssignment = async (reservationId: string, podId: string, timeslot: string | null) => {
    await supabase
      .from('timeslot_assignments')
      .delete()
      .eq('reservation_id', reservationId)
      .eq('pod_id', podId);

    if (timeslot) {
      const { error } = await supabase
        .from('timeslot_assignments')
        .insert({ reservation_id: reservationId, pod_id: podId, timeslot, event_id: eventId, organization_id: organizationId });

      if (error) {
        console.error('Error setting assignment:', error);
        return;
      }
    }
    invalidateReservations();
  };

  const updateAssignmentPrice = async (assignmentId: string, ticketPrice: number | null) => {
    const { error } = await supabase
      .from('timeslot_assignments')
      .update({ ticket_price: ticketPrice })
      .eq('id', assignmentId);

    if (error) {
      console.error('Error updating assignment price:', error);
      return;
    }
    invalidateReservations();
  };

  const blockSlot = async (podId: string, timeslot: string) => {
    if (!eventId) return;
    const { error } = await supabase
      .from('timeslot_blocked_slots')
      .insert({ pod_id: podId, timeslot, event_id: eventId, organization_id: organizationId });

    if (error) {
      console.error('Error blocking slot:', error);
      return;
    }
    invalidateBlocked();
  };

  const unblockSlot = async (podId: string, timeslot: string) => {
    const { error } = await supabase
      .from('timeslot_blocked_slots')
      .delete()
      .eq('pod_id', podId)
      .eq('timeslot', timeslot);

    if (error) {
      console.error('Error unblocking slot:', error);
      return;
    }
    invalidateBlocked();
  };

  const moveAssignment = async (reservationId: string, fromPodId: string, toPodId: string, newTimeslot: string) => {
    // Optimistic update
    setOptimisticReservations(prev => {
      const current = prev ?? reservationsData;
      return current.map(res => {
        if (res.id !== reservationId) return res;
        const updatedAssignments = res.assignments
          .filter(a => a.pod_id !== fromPodId)
          .concat([{
            id: 'optimistic-' + Date.now(),
            reservation_id: reservationId,
            pod_id: toPodId,
            timeslot: newTimeslot,
            ticket_price: res.assignments.find(a => a.pod_id === fromPodId)?.ticket_price ?? null,
          }]);
        return { ...res, assignments: updatedAssignments };
      });
    });

    await Promise.all([
      supabase
        .from('timeslot_assignments')
        .delete()
        .eq('reservation_id', reservationId)
        .eq('pod_id', fromPodId),
      supabase
        .from('timeslot_assignments')
        .insert({ reservation_id: reservationId, pod_id: toPodId, timeslot: newTimeslot, event_id: eventId, organization_id: organizationId }),
    ]);

    invalidateReservations();
  };

  const clearAllData = async () => {
    if (!eventId) return;

    const { data: res } = await supabase
      .from('timeslot_reservations')
      .select('id')
      .eq('event_id', eventId);

    const deletes = [
      Promise.resolve(supabase.from('timeslot_reservations').delete().eq('event_id', eventId)),
      Promise.resolve(supabase.from('timeslot_blocked_slots').delete().eq('event_id', eventId)),
    ];
    if (res && res.length > 0) {
      deletes.push(
        Promise.resolve(supabase.from('timeslot_assignments').delete().in('reservation_id', res.map(r => r.id)))
      );
    }
    await Promise.all(deletes);

    invalidateAll();
  };

  return {
    reservations,
    blockedSlots,
    loading,
    addReservation,
    updateReservation,
    deleteReservation,
    setTimeslotAssignment,
    updateAssignmentPrice,
    moveAssignment,
    blockSlot,
    unblockSlot,
    clearAllData,
    refetch: invalidateAll,
  };
}
