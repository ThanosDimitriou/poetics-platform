import { useState, useCallback, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { format } from 'date-fns';
import { useSharedRealtimeChannel } from '@/hooks/useSharedRealtimeChannel';
import { useOrganizationId } from '@/hooks/useOrganization';
import { validateEventTimeZone } from '@/lib/eventTimeZone';

export function getComputedStatus(event: { event_date: string; status: string }): 'upcoming' | 'active' | 'completed' | 'archived' {
  if (event.status === 'archived') return 'archived';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDate = new Date(event.event_date + 'T00:00:00');
  if (eventDate.getTime() === today.getTime()) return 'active';
  if (eventDate < today) return 'completed';
  return 'upcoming';
}

export type BookingMode = 'timeslot' | 'waitlist';

export interface TimeslotEvent {
  time_zone: string | null;
  id: string;
  name: string;
  event_date: string;
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
  default_ticket_price: number;
  is_active: boolean;
  status: 'upcoming' | 'active' | 'completed' | 'archived';
  booking_mode: BookingMode;
  is_flat_fee: boolean;
  flat_fee_amount: number | null;
  requires_prepayment: boolean;
  kiosk_mode: boolean;
  series_id: string | null;
  series_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventSeries {
  id: string;
  name: string;
  events: TimeslotEvent[];
  dateRange: { start: Date; end: Date };
}

export interface CreateSeriesInput {
  time_zone: string | null;
  name: string;
  startDate: Date;
  endDate: Date;
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
  default_ticket_price: number;
  booking_mode?: BookingMode;
  is_flat_fee?: boolean;
  flat_fee_amount?: number | null;
  requires_prepayment?: boolean;
  kiosk_mode?: boolean;
}

export interface CreateEventInput {
  time_zone: string | null;
  name: string;
  event_date: string;
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
  default_ticket_price: number;
  booking_mode?: BookingMode;
  is_flat_fee?: boolean;
  flat_fee_amount?: number | null;
  requires_prepayment?: boolean;
  kiosk_mode?: boolean;
}

async function fetchEventsFromDB(organizationId: string): Promise<TimeslotEvent[]> {
  const { data, error } = await supabase
    .from('timeslot_events')
    .select('*')
    .eq('organization_id', organizationId)
    .order('event_date', { ascending: false });

  if (error) {
    console.error('Error fetching events:', error);
    throw error;
  }
  return (data || []) as TimeslotEvent[];
}

export function useEvents() {
  const queryClient = useQueryClient();
  const [manualActiveId, setManualActiveId] = useState<string | null>(null);
  const organizationId = useOrganizationId();

  const { data: events = [], isLoading: loading } = useQuery({
    queryKey: ['events', organizationId],
    queryFn: () => fetchEventsFromDB(organizationId!),
    enabled: !!organizationId,
  });

  useSharedRealtimeChannel([
    { table: 'timeslot_events', callback: (payload) => {
      // Patch cache directly to avoid full refetch on every realtime event
      if (payload?.eventType === 'UPDATE' && payload.new) {
        const updated = payload.new as unknown as TimeslotEvent;
        queryClient.setQueryData<TimeslotEvent[]>(['events', organizationId], (old) => {
          if (!old) return old;
          const idx = old.findIndex(e => e.id === updated.id);
          if (idx === -1) return old;
          const patched = [...old];
          patched[idx] = { ...patched[idx], ...updated };
          return patched;
        });
        return;
      }
      if (payload?.eventType === 'DELETE' && payload.old) {
        const removed = payload.old as { id: string };
        queryClient.setQueryData<TimeslotEvent[]>(['events', organizationId], (old) =>
          old ? old.filter(e => e.id !== removed.id) : old
        );
        return;
      }
      // INSERT or unknown — fall back to refetch
      queryClient.invalidateQueries({ queryKey: ['events'] });
    } },
  ]);

  const activeEvent = useMemo(() => {
    // If manually selected in this session, use that
    if (manualActiveId) {
      const manual = events.find(e => e.id === manualActiveId);
      if (manual) return manual;
    }
    // Otherwise, prefer the DB-flagged active event — but only if it's not a past event
    const dbActive = events.find((e) => e.is_active);
    if (dbActive) {
      const status = getComputedStatus(dbActive);
      if (status === 'active' || status === 'upcoming') return dbActive;
      // DB says active but event is completed/archived — don't auto-select
    }
    // Auto-select today's event if one exists
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayEvent = events.find(e => {
      const d = new Date(e.event_date + 'T00:00:00');
      return d.getTime() === today.getTime();
    });
    if (todayEvent) return todayEvent;
    // No active event — show empty state
    return null;
  }, [events, manualActiveId]);

  const invalidate = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['events'] });
  }, [queryClient]);

  const createEvent = async (input: CreateEventInput): Promise<TimeslotEvent | null> => {
    if (!organizationId) throw new Error('Select an organization before creating an event.');
    const time_zone = validateEventTimeZone(input.time_zone);
    await supabase
      .from('timeslot_events')
      .update({ is_active: false })
      .eq('organization_id', organizationId);
    
    const { data, error } = await supabase
      .from('timeslot_events')
      .insert({ ...input, time_zone, is_active: true, status: 'upcoming', organization_id: organizationId })
      .select()
      .single();

    if (error) {
      console.error('Error creating event:', error);
      return null;
    }

    invalidate();
    return data as TimeslotEvent;
  };

  const updateEvent = async (id: string, updates: Partial<CreateEventInput & { status: string }>): Promise<void> => {
    if (!organizationId) throw new Error('Select an organization before editing an event.');
    const validated = updates.time_zone === undefined ? updates : { ...updates, time_zone: validateEventTimeZone(updates.time_zone) };
    const { error } = await supabase
      .from('timeslot_events')
      .update(validated)
      .eq('organization_id', organizationId)
      .eq('id', id);

    if (error) {
      console.error('Error updating event:', error);
      return;
    }
    invalidate();
  };

  const deleteEvent = async (id: string): Promise<void> => {
    if (!organizationId) throw new Error('Select an organization before deleting an event.');
    const { error } = await supabase
      .from('timeslot_events')
      .delete()
      .eq('id', id)
      .eq('organization_id', organizationId);

    if (error) {
      console.error('Error deleting event:', error);
      return;
    }
    invalidate();
  };

  const setActiveEvent = async (eventId: string): Promise<void> => {
    // Set locally immediately for responsiveness
    setManualActiveId(eventId);
    
    
    await supabase
      .from('timeslot_events')
      .update({ is_active: false })
      .eq('organization_id', organizationId);
    
    const { error } = await supabase
      .from('timeslot_events')
      .update({ is_active: true })
      .eq('id', eventId);

    if (error) {
      console.error('Error setting active event:', error);
      return;
    }
    invalidate();
  };

  const cloneEvent = async (eventId: string, newDate: string, newName?: string): Promise<TimeslotEvent | null> => {
    const sourceEvent = events.find(e => e.id === eventId);
    if (!sourceEvent) return null;

    return createEvent({
      name: newName || `${sourceEvent.name} (Copy)`,
      event_date: newDate,
      start_time: sourceEvent.start_time,
      end_time: sourceEvent.end_time,
      time_zone: sourceEvent.time_zone ?? null,
      slot_duration_minutes: sourceEvent.slot_duration_minutes,
      default_ticket_price: sourceEvent.default_ticket_price,
      kiosk_mode: sourceEvent.kiosk_mode,
    });
  };

  const createTodayEvent = async (): Promise<TimeslotEvent | null> => {
    const today = format(new Date(), 'yyyy-MM-dd');
    return createEvent({
      name: format(new Date(), 'EEEE, MMM d'),
      event_date: today,
      start_time: '18:00',
      end_time: '23:00',
      time_zone: null,
      slot_duration_minutes: 30,
      default_ticket_price: 0,
    });
  };

  const eventDates = useMemo(() => events.map(e => new Date(e.event_date)), [events]);

  const { series, standalone } = useMemo(() => {
    const seriesMap = new Map<string, TimeslotEvent[]>();
    const standaloneList: TimeslotEvent[] = [];

    events.forEach(event => {
      if (event.series_id) {
        const existing = seriesMap.get(event.series_id) || [];
        seriesMap.set(event.series_id, [...existing, event]);
      } else {
        standaloneList.push(event);
      }
    });

    const seriesList: EventSeries[] = [];
    seriesMap.forEach((seriesEvents, seriesId) => {
      const sortedEvents = seriesEvents.sort((a, b) =>
        new Date(a.event_date).getTime() - new Date(b.event_date).getTime()
      );
      seriesList.push({
        id: seriesId,
        name: sortedEvents[0].series_name || 'Untitled Series',
        events: sortedEvents,
        dateRange: {
          start: new Date(sortedEvents[0].event_date),
          end: new Date(sortedEvents[sortedEvents.length - 1].event_date),
        },
      });
    });

    seriesList.sort((a, b) => b.dateRange.start.getTime() - a.dateRange.start.getTime());
    return { series: seriesList, standalone: standaloneList };
  }, [events]);

  const renameEventSeries = async (seriesId: string, newName: string): Promise<void> => {
    const sortedSeriesEvents = events
      .filter(e => e.series_id === seriesId)
      .sort((a, b) => new Date(a.event_date).getTime() - new Date(b.event_date).getTime());

    const results = await Promise.all(
      sortedSeriesEvents.map((event, i) =>
        supabase
          .from('timeslot_events')
          .update({
            series_name: newName,
            name: `${newName} - Day ${i + 1}`,
          })
          .eq('id', event.id)
      )
    );
    results.forEach(r => {
      if (r.error) console.error('Error renaming series event:', r.error);
    });
    invalidate();
  };

  const createEventSeries = async (input: CreateSeriesInput): Promise<TimeslotEvent[] | null> => {
    if (!organizationId) throw new Error('Select an organization before creating a series.');
    const time_zone = validateEventTimeZone(input.time_zone);
    const seriesId = crypto.randomUUID();
    
    const dates: Date[] = [];
    const current = new Date(input.startDate);
    const end = new Date(input.endDate);
    while (current <= end) {
      dates.push(new Date(current));
      current.setDate(current.getDate() + 1);
    }

    if (dates.length === 0) return null;

    await supabase
      .from('timeslot_events')
      .update({ is_active: false })
      .eq('organization_id', organizationId);

    const eventsToInsert = dates.map((date, index) => ({
      name: `${input.name} - Day ${index + 1}`,
      event_date: format(date, 'yyyy-MM-dd'),
      start_time: input.start_time,
      end_time: input.end_time,
      time_zone,
      slot_duration_minutes: input.slot_duration_minutes,
      default_ticket_price: input.default_ticket_price,
      booking_mode: input.booking_mode || 'timeslot',
      series_id: seriesId,
      series_name: input.name,
      is_active: index === 0,
      is_flat_fee: input.is_flat_fee || false,
      flat_fee_amount: input.flat_fee_amount ?? null,
      requires_prepayment: input.requires_prepayment || false,
      kiosk_mode: input.kiosk_mode || false,
      status: 'upcoming',
      organization_id: organizationId,
    }));

    const { data, error } = await supabase
      .from('timeslot_events')
      .insert(eventsToInsert)
      .select();

    if (error) {
      console.error('Error creating event series:', error);
      return null;
    }

    invalidate();
    return data as TimeslotEvent[];
  };

  const updateSeriesTimeZone = async (seriesId: string, value: string): Promise<void> => {
    if (!organizationId) throw new Error('Select an organization before editing a series.');
    const time_zone = validateEventTimeZone(value);
    const { error } = await supabase.from('timeslot_events')
      .update({ time_zone })
      .eq('organization_id', organizationId)
      .eq('series_id', seriesId);
    if (error) throw error;
    invalidate();
  };

  return {
    events,
    activeEvent,
    loading,
    createEvent,
    updateEvent,
    deleteEvent,
    setActiveEvent,
    cloneEvent,
    createTodayEvent,
    createEventSeries,
    updateSeriesTimeZone,
    renameEventSeries,
    eventDates,
    series,
    standalone,
    refetch: invalidate,
  };
}
