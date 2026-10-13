import { createElement, type ReactNode } from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { OfflineProvider, OfflineScopeProvider } from '@/hooks/useOfflineScope';
import { OrganizationProvider } from '@/hooks/useOrganization';
import { usePods } from '@/hooks/usePods';
import { useSetupRequests } from '@/hooks/useSetupRequests';
import { enqueueOfflineMutation, getOfflineQueue } from '@/lib/offlineQueue';
import { executeOfflineMutation } from '@/lib/offlineSync';

const mocks = vi.hoisted(() => ({ from: vi.fn(), session: vi.fn(), notify: vi.fn(), onAuth: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from, auth: {
  getSession: mocks.session, onAuthStateChange: mocks.onAuth,
} } }));
vi.mock('@/hooks/useSharedRealtimeChannel', () => ({ useSharedRealtimeChannel: vi.fn() }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.notify }) }));
const scope = { organizationId: 'org-a', userId: 'alice' };
let updates: unknown[];
let filters: unknown[][];
let failUpdate: boolean;
let writeFailure: unknown;
function online(value: boolean) { Object.defineProperty(navigator, 'onLine', { configurable: true, value }); }
function wrapper(provider = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return ({ children }: { children: ReactNode }) => createElement(QueryClientProvider, { client },
    createElement(OrganizationProvider, { value: scope.organizationId }, provider
      ? createElement(OfflineProvider, { ...scope, children })
      : createElement(OfflineScopeProvider, { value: scope }, children)));
}

describe('real offline hooks and replay integration', () => {
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks(); online(true); updates = []; filters = []; failUpdate = false; writeFailure = null;
    mocks.session.mockResolvedValue({ data: { session: { user: { id: scope.userId }, access_token: 'local-token' } }, error: null });
    mocks.onAuth.mockReturnValue({ data: { subscription: { unsubscribe: vi.fn() } } });
    mocks.from.mockImplementation((table: string) => {
      let updating = false;
      const result = () => updating ? { data: failUpdate || writeFailure ? null : { id: 'pod-a' }, error: writeFailure || (failUpdate ? { message: 'Denied' } : null) }
        : { data: table === 'pods' ? [{ id: 'pod-a', name: 'Pod A', notes: '', status: 'Active' }]
          : table === 'setup_requests' ? [{ id: 'setup-a', pod_id: 'pod-a', status: 'pending', guest_name: 'Guest' }] : [], error: null };
      const chain = {
        select: () => chain, eq: (...args: unknown[]) => { filters.push(args); return chain; },
        in: () => chain, gte: () => chain, lte: () => chain, order: () => chain, range: () => chain,
        update: (payload: unknown) => { updating = true; updates.push(payload); return chain; },
        single: () => chain, abortSignal: () => chain, then: (resolve: (value: unknown) => void) => resolve(result()),
      };
      return chain;
    });
  });
  afterEach(() => { online(true); vi.restoreAllMocks(); });

  it('usePods persists offline edits, overlays server refetches and survives remount', async () => {
    const first = renderHook(() => usePods(), { wrapper: wrapper() });
    await waitFor(() => expect(first.result.current.pods).toHaveLength(1));
    online(false);
    await act(() => first.result.current.updatePod('pod-a', { notes: 'Needs cleaning', x_position: 32 }));
    expect(updates).toHaveLength(0);
    expect(getOfflineQueue(scope)).toHaveLength(1);
    expect(first.result.current.pods[0].notes).toBe('Needs cleaning');
    first.unmount();
    online(true);
    const second = renderHook(() => usePods(), { wrapper: wrapper() });
    await waitFor(() => expect(second.result.current.pods[0]?.notes).toBe('Needs cleaning'));
    second.unmount();
  });

  it('provider replays on reconnect with org-filtered durable writes', async () => {
    const invalidate = vi.spyOn(QueryClient.prototype, 'invalidateQueries');
    online(false);
    enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { x_position: 32, y_position: 38 });
    const hook = renderHook(() => null, { wrapper: wrapper(true) });
    await act(async () => { online(true); window.dispatchEvent(new Event('online')); });
    await waitFor(() => expect(getOfflineQueue(scope)).toHaveLength(0));
    expect(updates).toContainEqual({ x_position: 32, y_position: 38 });
    expect(filters).toContainEqual(['organization_id', 'org-a']);
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['customer-bookings-admin', scope.organizationId] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['report-data', scope.organizationId] });
    hook.unmount();
  });

  it('does not drop a denied replay or replay it as another user', async () => {
    const mutation = enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'offline' });
    failUpdate = true;
    await expect(executeOfflineMutation(scope, mutation)).rejects.toThrow('Denied');
    mocks.session.mockResolvedValue({ data: { session: { user: { id: 'bob' } } }, error: null });
    await expect(executeOfflineMutation(scope, mutation)).rejects.toThrow('Session changed');
    expect(updates).toHaveLength(1);
    expect(getOfflineQueue(scope)).toHaveLength(1);
  });

  it('queues setup acknowledgement and completion in order without network writes', async () => {
    const hook = renderHook(() => useSetupRequests(), { wrapper: wrapper() });
    await waitFor(() => expect(hook.result.current.requests).toHaveLength(1));
    online(false);
    await act(() => hook.result.current.acknowledgeRequest('setup-a', 'Alice'));
    expect(hook.result.current.requests[0].status).toBe('acknowledged');
    await act(() => hook.result.current.completeRequest('setup-a', 'Alice'));
    expect(hook.result.current.requests).toHaveLength(0);
    expect(getOfflineQueue(scope).map(m => m.type === 'setup_request_status' && m.payload.status)).toEqual(['acknowledged', 'completed']);
    expect(updates).toHaveLength(0);
    hook.unmount();
  });

  it('rejects offline playback state changes before any optimistic success', async () => {
    const hook = renderHook(() => usePods(), { wrapper: wrapper() });
    await waitFor(() => expect(hook.result.current.pods).toHaveLength(1));
    online(false);
    await act(async () => { await expect(hook.result.current.updatePod('pod-a', { launch_state: 'launched' })).rejects.toThrow(/requires a connection/); });
    expect(getOfflineQueue(scope)).toHaveLength(0);
    expect(updates).toHaveLength(0);
    hook.unmount();
  });

  it('queues safe pod edits when LAN stays online but the WAN request fails', async () => {
    const hook = renderHook(() => usePods(), { wrapper: wrapper() });
    await waitFor(() => expect(hook.result.current.pods).toHaveLength(1));
    writeFailure = { message: 'TypeError: Failed to fetch', code: '' };
    await act(() => hook.result.current.updatePod('pod-a', { notes: 'Persist through WAN outage' }));
    expect(navigator.onLine).toBe(true);
    expect(getOfflineQueue(scope)).toHaveLength(1);
    expect(hook.result.current.pods[0].notes).toBe('Persist through WAN outage');
    hook.unmount();
  });

  it('queues setup changes after a WAN failure while the browser reports online', async () => {
    const hook = renderHook(() => useSetupRequests(), { wrapper: wrapper() });
    await waitFor(() => expect(hook.result.current.requests).toHaveLength(1));
    writeFailure = new TypeError('Failed to fetch');
    await act(() => hook.result.current.acknowledgeRequest('setup-a', 'Alice'));
    expect(getOfflineQueue(scope)[0]).toMatchObject({ type: 'setup_request_status', entityId: 'setup-a' });
    expect(hook.result.current.requests[0].status).toBe('acknowledged');
    hook.unmount();
  });
});
