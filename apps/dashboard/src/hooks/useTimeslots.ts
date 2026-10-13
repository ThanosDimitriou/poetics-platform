import { useCallback } from 'react';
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
  revision: number;
}

export interface BlockedSlot {
  id: string;
  pod_id: string;
  timeslot: string;
  event_id: string | null;
}

async function fetchReservationsForEvent(organizationId: string, eventId: string): Promise<TimeslotReservation[]> {
  const { data: reservationsData, error: resError } = await supabase
    .from('timeslot_reservations').select('*')
    .eq('organization_id', organizationId).eq('event_id', eventId)
    .order('created_at', { ascending: true });
  if (resError) throw resError;
  const reservationIds = (reservationsData || []).map(r => r.id);
  let assignments: TimeslotAssignment[] = [];
  if (reservationIds.length > 0) {
    const { data, error } = await supabase.from('timeslot_assignments').select('*')
      .eq('organization_id', organizationId).eq('event_id', eventId).in('reservation_id', reservationIds);
    if (error) throw error;
    assignments = data || [];
  }
  return (reservationsData || []).map(res => ({ ...res, assignments: assignments.filter(a => a.reservation_id === res.id) }));
}

async function fetchBlockedSlotsForEvent(organizationId: string, eventId: string): Promise<BlockedSlot[]> {
  const { data, error } = await supabase.from('timeslot_blocked_slots').select('*')
    .eq('organization_id', organizationId).eq('event_id', eventId);
  if (error) throw error;
  return data || [];
}

export function useTimeslots(eventId?: string | null) {
  const queryClient = useQueryClient();
  const organizationId = useOrganizationId();
  const { data: reservations = [], isLoading: resLoading } = useQuery({
    queryKey: ['timeslot-reservations', organizationId, eventId],
    queryFn: () => fetchReservationsForEvent(organizationId!, eventId!),
    enabled: !!organizationId && !!eventId,
  });
  const { data: blockedSlots = [], isLoading: blockedLoading } = useQuery({
    queryKey: ['timeslot-blocked-slots', organizationId, eventId],
    queryFn: () => fetchBlockedSlotsForEvent(organizationId!, eventId!),
    enabled: !!organizationId && !!eventId,
  });

  // Reconcile confirmed database state after success AND failure. In particular,
  // never fabricate an optimistic assignment while a capacity check is pending.
  const invalidateAll = useCallback(() => Promise.all([
    queryClient.invalidateQueries({ queryKey: ['timeslot-reservations', organizationId, eventId] }),
    queryClient.invalidateQueries({ queryKey: ['timeslot-blocked-slots', organizationId, eventId] }),
  ]), [queryClient, organizationId, eventId]);
  useSharedRealtimeChannel([
    { table: 'timeslot_reservations', callback: () => { void invalidateAll(); } },
    { table: 'timeslot_assignments', callback: () => { void invalidateAll(); } },
    { table: 'timeslot_blocked_slots', callback: () => { void invalidateAll(); } },
  ]);

  const scope = () => {
    if (!organizationId || !eventId) throw new Error('Select an organization and event before editing the schedule.');
    return { organizationId, eventId };
  };
  const reconcile = async <T,>(operation: () => Promise<T>): Promise<T> => {
    try { return await operation(); }
    finally { await invalidateAll(); }
  };

  const addReservation = (guestName: string, film: string) => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const { data, error } = await supabase.from('timeslot_reservations')
      .insert({ guest_name: guestName, film, event_id: eventId, organization_id: organizationId }).select().single();
    if (error) throw error;
    return data;
  });

  const updateReservation = (id: string, updates: { guest_name?: string; film?: string }) => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const { error } = await supabase.from('timeslot_reservations').update(updates)
      .eq('organization_id', organizationId).eq('event_id', eventId).eq('id', id).select('id').single();
    if (error) throw error;
  });

  const deleteReservation = (id: string) => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const { error } = await supabase.from('timeslot_reservations').delete()
      .eq('organization_id', organizationId).eq('event_id', eventId).eq('id', id).select('id').single();
    if (error) throw error;
  });

  const replaceAssignment = (reservationId: string, fromPodId: string, toPodId: string, timeslot: string | null, requireSource = false) => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const reservation = reservations.find(r => r.id === reservationId);
    const sources = reservation?.assignments.filter(a => a.pod_id === fromPodId) ?? [];
    if (sources.length > 1) throw new Error('Multiple source assignments require review.');
    const source = sources[0];
    if (requireSource && !source) throw new Error('Source assignment changed. Refresh the schedule before retrying.');
    if (source && !Number.isSafeInteger(source.revision)) throw new Error('Refresh the schedule before editing this assignment.');
    const { error } = await supabase.rpc('set_schedule_assignment', {
      p_organization_id: organizationId, p_event_id: eventId, p_reservation_id: reservationId,
      p_from_pod_id: fromPodId, p_to_pod_id: toPodId, p_timeslot: timeslot,
      p_expected_id: source?.id ?? null, p_expected_revision: source?.revision ?? null,
    });
    if (error) throw error;
  });

  const setTimeslotAssignment = (reservationId: string, podId: string, timeslot: string | null) =>
    replaceAssignment(reservationId, podId, podId, timeslot);
  const moveAssignment = (reservationId: string, fromPodId: string, toPodId: string, timeslot: string) =>
    replaceAssignment(reservationId, fromPodId, toPodId, timeslot, true);

  const updateAssignmentPrice = (id: string, ticketPrice: number | null) => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const source = reservations.flatMap(r => r.assignments).find(a => a.id === id);
    if (!source || !Number.isSafeInteger(source.revision)) throw new Error('Refresh the schedule before editing this assignment.');
    const { error } = await supabase.from('timeslot_assignments').update({ ticket_price: ticketPrice })
      .eq('organization_id', organizationId).eq('event_id', eventId).eq('id', id)
      .eq('revision', source.revision).select('id').single();
    if (error) throw error;
  });

  const blockSlot = (podId: string, timeslot: string) => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const { error } = await supabase.from('timeslot_blocked_slots')
      .insert({ pod_id: podId, timeslot, event_id: eventId, organization_id: organizationId }).select('id').single();
    if (error) throw error;
  });
  const unblockSlot = (podId: string, timeslot: string) => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const { error } = await supabase.from('timeslot_blocked_slots').delete()
      .eq('organization_id', organizationId).eq('event_id', eventId)
      .eq('pod_id', podId).eq('timeslot', timeslot).select('id').single();
    if (error) throw error;
  });
  const clearAllData = () => reconcile(async () => {
    const { organizationId, eventId } = scope();
    const { error } = await supabase.rpc('clear_event_schedule', { p_organization_id: organizationId, p_event_id: eventId });
    if (error) throw error;
  });

  return {
    reservations, blockedSlots, loading: resLoading || blockedLoading,
    addReservation, updateReservation, deleteReservation, setTimeslotAssignment,
    updateAssignmentPrice, moveAssignment, blockSlot, unblockSlot, clearAllData, refetch: invalidateAll,
  };
}
