/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { supabase } from '@/integrations/supabase/client';
import { OFFLINE_CHANGED, clearOfflineUserCache, flushOfflineQueue, getOfflineQueue, type OfflineMutation, type OfflineScope } from '@/lib/offlineQueue';
import { executeOfflineMutation, refreshOfflinePins } from '@/lib/offlineSync';

const OfflineContext = createContext<OfflineScope | null>(null);
export const OfflineScopeProvider = OfflineContext.Provider;
export const useOfflineScope = () => useContext(OfflineContext);
const EMPTY_QUEUE: OfflineMutation[] = [];

export function useOfflineQueue() {
  const scope = useOfflineScope();
  const [snapshot, setSnapshot] = useState(() => ({ scope, queue: getOfflineQueue(scope) }));
  useEffect(() => {
    const update = () => setSnapshot({ scope, queue: getOfflineQueue(scope) });
    update();
    window.addEventListener(OFFLINE_CHANGED, update);
    window.addEventListener('storage', update);
    return () => { window.removeEventListener(OFFLINE_CHANGED, update); window.removeEventListener('storage', update); };
  }, [scope]);
  // Never expose the previous scope during the render before the effect updates.
  return snapshot.scope?.organizationId === scope?.organizationId && snapshot.scope?.userId === scope?.userId
    ? snapshot.queue : EMPTY_QUEUE;
}

export function OfflineProvider({ organizationId, userId, children }: OfflineScope & { children: ReactNode }) {
  const scope = useMemo(() => ({ organizationId, userId }), [organizationId, userId]);
  const queryClient = useQueryClient();
  useEffect(() => {
    let active = true;
    let busy = false;
    let lastPinRefresh = 0;
    const controller = new AbortController();
    const isActive = () => active && navigator.onLine;
    const invalidateViews = () => {
      for (const key of ['pods', 'setup-requests-active', 'setup-requests-completed', 'customer-bookings-admin', 'report-data']) {
        void queryClient.invalidateQueries({ queryKey: [key, organizationId] });
      }
    };
    const synchronize = async () => {
      if (!isActive() || busy) return;
      busy = true;
      try {
        const result = await flushOfflineQueue(scope, m => executeOfflineMutation(scope, m, isActive, controller.signal), isActive);
        if (result.flushedCount && active) {
          invalidateViews();
        }
        if (isActive() && Date.now() - lastPinRefresh > 60_000) {
          await refreshOfflinePins(scope, isActive);
          lastPinRefresh = Date.now();
        }
      } catch {
        // Preserve cached passes and queued work on network/storage failures.
        // Individual mutation failures are persisted and visible in health UI.
      } finally { busy = false; }
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (session && session.user.id !== userId)) {
        active = false;
        controller.abort();
        clearOfflineUserCache(userId);
        queryClient.clear();
      }
    });
    void synchronize();
    const retry = () => { void synchronize(); };
    const timer = window.setInterval(retry, 30_000);
    window.addEventListener('online', retry);
    window.addEventListener('poetics:offline_retry', retry);
    window.addEventListener('poetics:bookings_changed', invalidateViews);
    return () => {
      active = false; controller.abort(); subscription.unsubscribe(); window.clearInterval(timer);
      window.removeEventListener('online', retry); window.removeEventListener('poetics:offline_retry', retry);
      window.removeEventListener('poetics:bookings_changed', invalidateViews);
    };
  }, [scope, userId, organizationId, queryClient]);
  return <OfflineContext.Provider value={scope}>{children}</OfflineContext.Provider>;
}
