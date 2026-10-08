import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  enqueueOfflineMutation,
  getOfflineQueue,
  flushOfflineQueue,
  clearOfflineQueue,
} from '@/lib/offlineQueue';

describe('usePods offline mutation queue & sync', () => {
  beforeEach(() => {
    localStorage.clear();
    clearOfflineQueue();
    vi.clearAllMocks();
  });

  it('updatePod while offline: queues mutation locally without crashing', () => {
    const mut = enqueueOfflineMutation('pod_update', 'pod-alpha', {
      status: 'occupied',
      current_experience_id: 'exp-789',
    });

    const queue = getOfflineQueue();
    expect(queue).toHaveLength(1);
    expect(queue[0].entityId).toBe('pod-alpha');
    expect((queue[0].payload as { status?: string }).status).toBe('occupied');
  });

  it('network online event: pending updates flushed to executor', async () => {
    enqueueOfflineMutation('pod_update', 'pod-1', { status: 'occupied' });
    enqueueOfflineMutation('pod_command', 'pod-2', { action: 'pause' });

    const serverCalls: string[] = [];
    const mockExecutor = vi.fn(async (mutation) => {
      serverCalls.push(mutation.entityId);
      return true;
    });

    const res = await flushOfflineQueue(mockExecutor);

    expect(res.flushedCount).toBe(2);
    expect(res.remainingCount).toBe(0);
    expect(serverCalls).toEqual(['pod-1', 'pod-2']);
    expect(getOfflineQueue()).toHaveLength(0);
  });

  it('optimistic updates are preserved if flush partially fails', async () => {
    enqueueOfflineMutation('pod_update', 'pod-1', { status: 'occupied' });
    enqueueOfflineMutation('pod_update', 'pod-2', { status: 'maintenance' });

    const mockExecutor = vi.fn(async (mutation) => {
      if (mutation.entityId === 'pod-1') return true;
      return false; // pod-2 rejected by temporary server error
    });

    const res = await flushOfflineQueue(mockExecutor);

    expect(res.flushedCount).toBe(1);
    expect(res.failedCount).toBe(1);
    expect(res.remainingCount).toBe(1);

    const remaining = getOfflineQueue();
    expect(remaining).toHaveLength(1);
    expect(remaining[0].entityId).toBe('pod-2');
    expect(remaining[0].retryCount).toBe(1);
  });
});
