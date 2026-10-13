import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { OrganizationProvider } from '@/hooks/useOrganization';
import { useTimeslots, type TimeslotReservation } from '@/hooks/useTimeslots';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from, rpc } }));
vi.mock('@/hooks/useSharedRealtimeChannel', () => ({ useSharedRealtimeChannel: vi.fn() }));

const original = { id: 'assignment-1', reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '10:00-10:30', ticket_price: 15, revision: 4 };
const reservation: TimeslotReservation = { id: 'res-1', event_id: 'event-1', guest_name: 'Alice', film: '', created_at: '', assignments: [original] };
type Call = { table: string; operation: string; filters: [string, unknown][]; payload?: unknown };
let calls: Call[];
let writeError: { code: string; message: string } | null;

beforeEach(() => {
  vi.clearAllMocks();
  calls = [];
  writeError = null;
  rpc.mockResolvedValue({ data: null, error: null });
  from.mockImplementation((table: string) => {
    const call: Call = { table, operation: 'read', filters: [] };
    calls.push(call);
    const result = () => ({
      data: table === 'timeslot_reservations' ? [reservation] : table === 'timeslot_assignments' ? [original] : [],
      error: call.operation === 'read' ? null : writeError,
    });
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: (field: string, value: unknown) => { call.filters.push([field, value]); return builder; },
      in: vi.fn().mockReturnThis(),
      order: () => Promise.resolve(result()),
      update: (payload: unknown) => { call.operation = 'update'; call.payload = payload; return builder; },
      insert: (payload: unknown) => { call.operation = 'insert'; call.payload = payload; return builder; },
      delete: () => { call.operation = 'delete'; return builder; },
      single: () => Promise.resolve({ data: { id: 'row-1' }, error: writeError }),
      then: (resolve: (value: unknown) => unknown) => Promise.resolve(result()).then(resolve),
    };
    return builder;
  });
});

function setup(org: string | null = 'org-1', event: string | null = 'event-1') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  client.setQueryData(['timeslot-reservations', org, event], [reservation]);
  client.setQueryData(['timeslot-blocked-slots', org, event], []);
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const hook = renderHook(() => useTimeslots(event), { wrapper: ({ children }) => (
    <QueryClientProvider client={client}><OrganizationProvider value={org}>{children}</OrganizationProvider></QueryClientProvider>
  ) });
  return { ...hook, invalidate };
}

describe('atomic scheduling and reconciliation', () => {
  it.each(['replace', 'move'] as const)('%s capacity rejection keeps original assignment and refetches authoritative state', async mode => {
    const conflict = { code: '23505', message: 'Slot is occupied' };
    rpc.mockResolvedValue({ data: null, error: conflict });
    const { result, invalidate } = setup();
    await act(async () => {
      const operation = mode === 'move'
        ? result.current.moveAssignment('res-1', 'pod-1', 'pod-2', '10:30-11:00')
        : result.current.setTimeslotAssignment('res-1', 'pod-1', '10:30-11:00');
      expect(result.current.reservations[0].assignments).toEqual([original]);
      await expect(operation).rejects.toEqual(conflict);
    });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('set_schedule_assignment', expect.objectContaining({
      p_organization_id: 'org-1', p_event_id: 'event-1', p_expected_id: 'assignment-1', p_expected_revision: 4,
      p_from_pod_id: 'pod-1', p_to_pod_id: mode === 'move' ? 'pod-2' : 'pod-1',
    }));
    expect(calls.every(call => call.operation === 'read')).toBe(true);
    expect(result.current.reservations[0].assignments).toEqual([original]);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['timeslot-reservations', 'org-1', 'event-1'] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['timeslot-blocked-slots', 'org-1', 'event-1'] });
  });

  it('unassignment is a version-checked RPC, not an unconditional delete', async () => {
    const { result } = setup();
    await act(async () => { await result.current.setTimeslotAssignment('res-1', 'pod-1', null); });
    expect(rpc).toHaveBeenCalledWith('set_schedule_assignment', expect.objectContaining({ p_timeslot: null, p_expected_id: original.id, p_expected_revision: 4 }));
    expect(calls.every(call => call.operation === 'read')).toBe(true);
  });

  it('new assignment sends expected absence so a concurrent assignment is not replaced', async () => {
    const { result } = setup();
    await act(async () => { await result.current.setTimeslotAssignment('new-reservation', 'pod-1', '10:30-11:00'); });
    expect(rpc).toHaveBeenCalledWith('set_schedule_assignment', expect.objectContaining({ p_expected_id: null, p_expected_revision: null }));
  });

  it('unblocking targets only the active organization and event', async () => {
    const { result } = setup();
    await act(async () => { await result.current.unblockSlot('pod-1', '10:30-11:00'); });
    expect(calls.find(call => call.operation === 'delete')).toEqual({
      table: 'timeslot_blocked_slots', operation: 'delete',
      filters: [['organization_id', 'org-1'], ['event_id', 'event-1'], ['pod_id', 'pod-1'], ['timeslot', '10:30-11:00']],
    });
  });

  it('reservation edits/deletes and price updates scope IDs and propagate RLS/stale-row failures', async () => {
    writeError = { code: 'PGRST116', message: 'No row updated' };
    const { result } = setup();
    for (const operation of [
      () => result.current.updateReservation('res-1', { guest_name: 'Edited' }),
      () => result.current.deleteReservation('res-1'),
      () => result.current.updateAssignmentPrice('assignment-1', 20),
    ]) await act(async () => { await expect(operation()).rejects.toEqual(writeError); });
    const writes = calls.filter(call => call.operation !== 'read');
    expect(writes).toHaveLength(3);
    for (const call of writes) {
      expect(call.filters).toContainEqual(['organization_id', 'org-1']);
      expect(call.filters).toContainEqual(['event_id', 'event-1']);
    }
    expect(writes[2].filters).toContainEqual(['revision', 4]);
  });

  it('clearing uses one atomic RPC and propagates failure', async () => {
    rpc.mockResolvedValue({ error: { code: '42501' } });
    const { result } = setup();
    await act(async () => { await expect(result.current.clearAllData()).rejects.toEqual({ code: '42501' }); });
    expect(rpc).toHaveBeenCalledExactlyOnceWith('clear_event_schedule', { p_organization_id: 'org-1', p_event_id: 'event-1' });
    expect(calls.every(call => call.operation === 'read')).toBe(true);
  });

  it('missing scope rejects before any network mutation', async () => {
    const { result } = setup(null, null);
    await act(async () => { await expect(result.current.unblockSlot('pod-1', '10:30-11:00')).rejects.toThrow(/Select an organization and event/); });
    expect(from).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});
