import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/hooks/useAuth';
import { cacheActivePins, enqueueOfflineMutation, getOfflinePinCache, getOfflineQueue } from '@/lib/offlineQueue';

const mocks = vi.hoisted(() => ({ getSession: vi.fn(), onAuth: vi.fn(), from: vi.fn(), signOut: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from, auth: {
  getSession: mocks.getSession, onAuthStateChange: mocks.onAuth, signOut: mocks.signOut,
} } }));
const session = (id: string) => ({ user: { id, email: `${id}@example.test`, user_metadata: {} }, access_token: id });
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }
let listener: (event: string, value: ReturnType<typeof session> | null) => Promise<void>;
const scope = { organizationId: 'org-a', userId: 'alice' };

describe('auth lifecycle isolation', () => {
  beforeEach(() => {
    localStorage.clear(); vi.clearAllMocks();
    mocks.onAuth.mockImplementation(callback => { listener = callback; return { data: { subscription: { unsubscribe: vi.fn() } } }; });
    mocks.getSession.mockResolvedValue({ data: { session: null } });
    mocks.signOut.mockImplementation(() => listener('SIGNED_OUT', null));
    mocks.from.mockImplementation((table: string) => {
      const chain = { select: () => chain, eq: () => chain,
        maybeSingle: async () => ({ data: null }),
        then: (resolve: (value: unknown) => void) => resolve({ data: table === 'organization_members'
          ? [{ organization_id: scope.organizationId, role: 'admin', display_name: 'Alice', organizations: { name: 'Org A' } }] : null, error: null }),
      };
      return chain;
    });
  });
  function mount() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const hook = renderHook(() => useAuth(), { wrapper: ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider> });
    return { ...hook, client };
  }

  it('ignores late bootstrap session after a different user signs in', async () => {
    const initial = deferred<{ data: { session: ReturnType<typeof session> } }>();
    mocks.getSession.mockReturnValue(initial.promise);
    const hook = mount();
    await act(() => listener('SIGNED_IN', session('bob')));
    await act(async () => { initial.resolve({ data: { session: session('alice') } }); });
    expect(hook.result.current.user?.id).toBe('bob');
    hook.unmount();
  });

  it('clears query data on logout, preserving unsent work only under the original scope', async () => {
    const hook = mount();
    await act(() => listener('SIGNED_IN', session('alice')));
    await waitFor(() => expect(hook.result.current.membershipsLoaded).toBe(true));
    hook.client.setQueryData(['guests', scope.organizationId], ['Private guest']);
    enqueueOfflineMutation(scope, 'pod_update', 'pod-a', { notes: 'Unsent work' });
    await act(() => hook.result.current.logout());
    expect(hook.client.getQueryData(['guests', scope.organizationId])).toBeUndefined();
    expect(hook.result.current.membership).toBeNull();
    expect(getOfflineQueue(scope)).toHaveLength(1);
    expect(getOfflineQueue({ ...scope, userId: 'bob' })).toEqual([]);
    hook.unmount();
  });

  it('does not start deferred membership loading after immediate sign-out', async () => {
    const hook = mount();
    await act(async () => { await listener('SIGNED_IN', session('alice')); await listener('SIGNED_OUT', null); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
    expect(mocks.from).not.toHaveBeenCalled();
    expect(hook.result.current.isAuthenticated).toBe(false);
    hook.unmount();
  });

  it('clears the old account’s cached passes during a direct user switch', async () => {
    const hook = mount();
    await act(() => listener('SIGNED_IN', session('alice')));
    cacheActivePins(scope, [{ bookingId: 'booking-a', pin: '000042', guestName: 'Cached Guest', eventId: 'event-a', isCheckedIn: false, expiresAt: new Date(Date.now() + 3600_000).toISOString() }]);
    await act(() => listener('SIGNED_IN', session('bob')));
    expect(getOfflinePinCache(scope)).toEqual([]);
    hook.unmount();
  });
});
