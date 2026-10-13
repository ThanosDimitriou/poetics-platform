import { useCallback, useMemo } from 'react';
import { useOrganizationId } from '@/hooks/useOrganization';
import type { Pod } from '@/types/pod';
import { useOfflineScope } from '@/hooks/useOfflineScope';
import { getOfflineQueue } from '@/lib/offlineQueue';

// Both automation hooks can target the same pod. Serialize them across hooks,
// including StrictMode remounts, without retaining completed network requests.
const pendingPods = new Set<string>();
const RETRY_DELAY_MS = 15_000;

export function useAutomaticPodUpdates(
  updatePod: (id: string, updates: Partial<Pod>) => Promise<void>,
  resetKey?: unknown,
) {
  const organizationId = useOrganizationId();
  const scope = useOfflineScope();
  // These dependencies define the lifetime of mutable bookkeeping, not its contents.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const completed = useMemo(() => new Set<string>(), [organizationId, resetKey]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const retryAfter = useMemo(() => new Map<string, number>(), [organizationId]);

  const isBlocked = useCallback((podId: string) => !organizationId || !navigator.onLine
    || pendingPods.has(`${organizationId}:${podId}`)
    || getOfflineQueue(scope).some(m => m.entityId === podId)
    || (retryAfter.get(podId) ?? 0) > Date.now(), [organizationId, retryAfter, scope]);

  const persist = useCallback((podId: string, key: string, updates: Partial<Pod>, message: string) => {
    if (completed.has(key) || isBlocked(podId)) return;
    const podKey = `${organizationId}:${podId}`;
    pendingPods.add(podKey);
    void (async () => {
      try {
        await updatePod(podId, updates);
        // Capture this generation's set: a late completion from another event
        // or organization must not suppress work in the new scope.
        completed.add(key);
        retryAfter.delete(podId);
        console.log(message);
      } catch (error) {
        retryAfter.set(podId, Date.now() + RETRY_DELAY_MS);
        console.warn('[AutoPodUpdate] Persistence failed; retrying on a later check', error);
      } finally {
        pendingPods.delete(podKey);
      }
    })();
  }, [completed, isBlocked, organizationId, retryAfter, updatePod]);

  return { completed, isBlocked, persist };
}
