import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganizationProvider } from '@/hooks/useOrganization';
import { useEvents, type CreateEventInput } from '@/hooks/useEvents';
import { normalizeEventTimeZone } from '@/lib/eventTimeZone';
import { venueEvent } from './helpers/event-timezone-fixtures';

const { from, insert, update, eq } = vi.hoisted(() => ({ from: vi.fn(), insert: vi.fn(), update: vi.fn(), eq: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
vi.mock('@/hooks/useSharedRealtimeChannel', () => ({ useSharedRealtimeChannel: vi.fn() }));

const input: CreateEventInput = {
  name: 'Venue Day', event_date: '2030-06-15', start_time: '18:00', end_time: '23:00',
  time_zone: 'Europe/Athens', slot_duration_minutes: 30, default_ticket_price: 0,
};

function setup(timeZone: string | null = 'Asia/Tokyo') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(['events', 'org-1'], [venueEvent({ time_zone: timeZone })]);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const hook = renderHook(() => useEvents(), { wrapper: ({ children }) => (
    <QueryClientProvider client={client}><OrganizationProvider value="org-1">{children}</OrganizationProvider></QueryClientProvider>
  ) });
  return { ...hook, invalidate };
}

beforeEach(() => {
  vi.clearAllMocks();
  from.mockImplementation(() => {
    const builder = {
      insert, update, eq,
      select: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
      single: vi.fn().mockResolvedValue({ data: venueEvent(), error: null }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [venueEvent()], error: null }).then(resolve),
    };
    insert.mockImplementation(() => builder);
    update.mockImplementation(() => builder);
    eq.mockImplementation(() => builder);
    return builder;
  });
});

describe('venue zone persistence and tenant scope', () => {
  it('persists the explicit event zone and active organization', async () => {
    const { result, invalidate } = setup();
    await act(async () => { await result.current.createEvent(input); });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ time_zone: 'Europe/Athens', organization_id: 'org-1' }));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['events'] });
  });

  it('updates only the selected tenant event', async () => {
    const { result } = setup();
    await act(async () => { await result.current.updateEvent('event-1', { time_zone: 'America/New_York' }); });
    expect(update).toHaveBeenCalledWith({ time_zone: 'America/New_York' });
    expect(eq).toHaveBeenCalledWith('organization_id', 'org-1');
    expect(eq).toHaveBeenCalledWith('id', 'event-1');
  });

  it.each(['Asia/Tokyo', null])('preserves source zone %s on a cloned event', async timeZone => {
    const { result } = setup(timeZone);
    await act(async () => { await result.current.cloneEvent('event-1', '2030-06-16'); });
    expect(insert).toHaveBeenCalledWith(expect.objectContaining({ time_zone: timeZone, event_date: '2030-06-16', organization_id: 'org-1' }));
  });

  it('writes the selected zone to every new day of a series', async () => {
    const { result } = setup();
    await act(async () => {
      await result.current.createEventSeries({ ...input, startDate: new Date(2030, 5, 15), endDate: new Date(2030, 5, 17) });
    });
    expect(insert).toHaveBeenCalledTimes(1);
    expect(insert.mock.calls[0][0]).toHaveLength(3);
    for (const day of insert.mock.calls[0][0]) {
      expect(day).toMatchObject({ time_zone: 'Europe/Athens', organization_id: 'org-1' });
    }
  });

  it('updates a whole series with one tenant-scoped mutation', async () => {
    const { result } = setup();
    await act(async () => { await result.current.updateSeriesTimeZone('series-1', 'UTC'); });
    expect(update).toHaveBeenCalledExactlyOnceWith({ time_zone: 'UTC' });
    expect(eq).toHaveBeenCalledWith('organization_id', 'org-1');
    expect(eq).toHaveBeenCalledWith('series_id', 'series-1');
  });

  it('rejects invalid zones before any write in all configuration mutation paths', async () => {
    const { result } = setup();
    await expect(result.current.createEvent({ ...input, time_zone: 'Invalid/Venue' })).rejects.toThrow(/IANA/);
    await expect(result.current.updateEvent('event-1', { time_zone: 'EST' })).rejects.toThrow(/IANA/);
    await expect(result.current.createEventSeries({ ...input, time_zone: '+02:00', startDate: new Date(), endDate: new Date() })).rejects.toThrow(/IANA/);
    await expect(result.current.updateSeriesTimeZone('series-1', 'right/Europe/Athens')).rejects.toThrow(/IANA/);
    expect(from).not.toHaveBeenCalled();
  });

  it('normalizes entered IANA names without deriving a browser default', () => {
    expect(normalizeEventTimeZone(' europe/athens ')).toBe('Europe/Athens');
    expect(normalizeEventTimeZone('UTC')).toBe('UTC');
    expect(normalizeEventTimeZone('')).toBeNull();
  });
});
