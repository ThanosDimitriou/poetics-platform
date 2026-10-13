import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAutoExperienceAssign } from '@/hooks/useAutoExperienceAssign';
import { useAutoClearExpiredLaunch } from '@/hooks/useAutoClearExpiredLaunch';
import type { Pod } from '@/types/pod';
import type { TimeslotReservation } from '@/hooks/useTimeslots';
import type { PodDeviceInfo } from '@/hooks/usePodDevices';
import { enqueueOfflineMutation } from '@/lib/offlineQueue';

const scope = vi.hoisted(() => ({ organizationId: 'org-1', userId: 'operator' }));
vi.mock('@/hooks/useOrganization', () => ({ useOrganizationId: () => scope.organizationId }));
vi.mock('@/hooks/useOfflineScope', () => ({ useOfflineScope: () => scope }));

const now = new Date(2026, 9, 13, 12, 10);
const idlePod = {
  id: 'pod-auto', name: 'Automatic Pod', selected_experience: '', launch_state: 'idle', kiosk_mode: false,
  updated_by: 'auto', updated_at: new Date(now.getTime() - 60_000).toISOString(),
} as Pod;
const expiredPod = {
  ...idlePod, launch_state: 'launched', selected_experience: 'Genesis',
  launched_at: new Date(now.getTime() - 20 * 60_000).toISOString(),
  eta_end_at: new Date(now.getTime() - 10 * 60_000).toISOString(),
} as Pod;
const reservations = [{ id: 'res-1', film: 'Genesis', guest_name: 'Guest', assignments: [{ pod_id: idlePod.id, timeslot: '12:00-12:30' }] }] as TimeslotReservation[];
const experiences = [{ id: 'exp-1', name: 'Genesis', duration_minutes: 10, duration_seconds: 0 }];

function device(playbackState = 'idle', heartbeatAt = Date.now()): PodDeviceInfo {
  return { isOnline: true, telemetry: { playback_state: playbackState, heartbeat_at: new Date(heartbeatAt).toISOString() } } as PodDeviceInfo;
}

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.setSystemTime(now);
  scope.organizationId = 'org-1';
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('automatic pod persistence', () => {
  it('does not retry or produce errors while a pod has unsynchronized operator edits', async () => {
    enqueueOfflineMutation(scope, 'pod_update', idlePod.id, { notes: 'Pending operator change' });
    const updatePod = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useAutoExperienceAssign({ pods: [idlePod], reservations, experiences, operatorName: 'Operator', updatePod }));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(updatePod).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalled();
  });
  it('does not run either automation offline, and resumes on reconnect', async () => {
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const updatePod = vi.fn().mockResolvedValue(undefined);
    renderHook(() => {
      useAutoExperienceAssign({ pods: [idlePod], reservations, experiences, operatorName: 'Operator', updatePod });
      useAutoClearExpiredLaunch({ pods: [{ ...expiredPod, id: 'expired' }], updatePod, deviceByPod: new Map([['expired', device()]]) });
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).not.toHaveBeenCalled();
    online.mockReturnValue(true);
    await act(async () => { window.dispatchEvent(new Event('online')); });
    expect(updatePod).toHaveBeenCalledTimes(2);
  });

  it('does not mark assignment successful or duplicate it while persistence is pending', async () => {
    let resolve!: () => void;
    const updatePod = vi.fn().mockImplementation(() => new Promise<void>(done => { resolve = done; }));
    const { rerender } = renderHook(({ pods }) => useAutoExperienceAssign({ pods, reservations, experiences, operatorName: 'Operator', updatePod }), { initialProps: { pods: [idlePod] } });
    expect(updatePod).toHaveBeenCalledOnce();
    expect(updatePod).toHaveBeenCalledWith(idlePod.id, { selected_experience: 'Genesis', updated_by: 'auto-stage (Operator)' });
    rerender({ pods: [{ ...idlePod }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(updatePod).toHaveBeenCalledOnce();
    expect(console.log).not.toHaveBeenCalled();
    await act(async () => { resolve(); });
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('no launch command sent'));
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).toHaveBeenCalledOnce();
  });

  it('retries a rejected assignment on a later check without rerender retry loops', async () => {
    const updatePod = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
    const { rerender } = renderHook(({ pods }) => useAutoExperienceAssign({ pods, reservations, experiences, operatorName: 'Operator', updatePod }), { initialProps: { pods: [idlePod] } });
    await act(async () => {});
    expect(console.log).not.toHaveBeenCalled();
    rerender({ pods: [{ ...idlePod }] });
    rerender({ pods: [{ ...idlePod }] });
    expect(updatePod).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).toHaveBeenCalledTimes(2);
    expect(console.log).toHaveBeenCalledOnce();
  });

  it('retries kiosk target persistence instead of remembering failed assignment', async () => {
    const updatePod = vi.fn().mockRejectedValueOnce(new Error('denied')).mockResolvedValue(undefined);
    renderHook(() => useAutoExperienceAssign({ pods: [{ ...idlePod, kiosk_mode: true }], reservations, experiences, operatorName: 'Operator', updatePod }));
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).toHaveBeenCalledTimes(2);
    expect(updatePod).toHaveBeenLastCalledWith(idlePod.id, { selected_experience: 'Genesis', updated_by: 'auto-kiosk (Operator)' });
  });

  it('does not duplicate a confirmed-device reconciliation in flight and retries failure', async () => {
    let reject!: (error: Error) => void;
    const updatePod = vi.fn().mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; })).mockResolvedValue(undefined);
    const { rerender } = renderHook(({ pods }) => useAutoClearExpiredLaunch({ pods, updatePod, deviceByPod: new Map([[expiredPod.id, device()]]) }), { initialProps: { pods: [expiredPod] } });
    rerender({ pods: [{ ...expiredPod }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).toHaveBeenCalledOnce();
    await act(async () => { reject(new Error('clear denied')); });
    expect(console.log).not.toHaveBeenCalled();
    rerender({ pods: [{ ...expiredPod }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).toHaveBeenCalledTimes(2);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    expect(updatePod).toHaveBeenCalledTimes(2);
  });

  it('serializes overlapping kiosk staging/reconciliation hooks for the same pod', async () => {
    let resolve!: () => void;
    const updatePod = vi.fn().mockImplementation(() => new Promise<void>(done => { resolve = done; }));
    renderHook(() => {
      const pod = { ...expiredPod, kiosk_mode: true, selected_experience: 'Old film' };
      useAutoExperienceAssign({ pods: [pod], reservations, experiences, operatorName: 'Operator', updatePod });
      useAutoClearExpiredLaunch({ pods: [pod], updatePod, deviceByPod: new Map([[pod.id, device()]]) });
    });
    expect(updatePod).toHaveBeenCalledOnce();
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).toHaveBeenCalledOnce();
    await act(async () => { resolve(); });
  });

  it('does not let an old event completion suppress the new event assignment', async () => {
    let resolve!: () => void;
    const updatePod = vi.fn().mockImplementationOnce(() => new Promise<void>(done => { resolve = done; })).mockResolvedValue(undefined);
    const { rerender } = renderHook(({ slots }) => useAutoExperienceAssign({ pods: [idlePod], reservations: slots, experiences, operatorName: 'Operator', updatePod }), { initialProps: { slots: reservations } });
    rerender({ slots: [{ ...reservations[0], id: 'res-2', film: 'Feather' }] });
    expect(updatePod).toHaveBeenCalledOnce();
    await act(async () => { resolve(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).toHaveBeenCalledTimes(2);
    expect(updatePod).toHaveBeenLastCalledWith(idlePod.id, expect.objectContaining({ selected_experience: 'Feather' }));
  });

  it.each(['playing', 'loading', 'paused'])('preserves actual %s playback across a slot cutoff or replacement', async state => {
    const updatePod = vi.fn().mockResolvedValue(undefined);
    const deviceByPod = new Map([[expiredPod.id, device(state)]]);
    const { rerender } = renderHook(({ slots }) => {
      useAutoExperienceAssign({ pods: [expiredPod], reservations: slots, experiences, operatorName: 'Operator', updatePod, deviceByPod });
      useAutoClearExpiredLaunch({ pods: [expiredPod], updatePod, deviceByPod });
    }, { initialProps: { slots: [] as TimeslotReservation[] } });
    await act(async () => {});
    expect(updatePod).not.toHaveBeenCalled();
    rerender({ slots: [{ ...reservations[0], film: 'Replacement' }] });
    await act(async () => { await vi.advanceTimersByTimeAsync(15_000); });
    expect(updatePod).not.toHaveBeenCalled();
  });

  it('does not assume a lost or stale headset stopped when ETA expires', async () => {
    const updatePod = vi.fn().mockResolvedValue(undefined);
    const { rerender } = renderHook(({ info }) => {
      const deviceByPod = info ? new Map([[expiredPod.id, info]]) : undefined;
      useAutoExperienceAssign({ pods: [expiredPod], reservations: [], experiences, operatorName: 'Operator', updatePod, deviceByPod });
      useAutoClearExpiredLaunch({ pods: [expiredPod], updatePod, deviceByPod });
    }, { initialProps: { info: undefined as PodDeviceInfo | undefined } });
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    rerender({ info: device('idle', Date.now() - 60_000) });
    await act(async () => {});
    expect(updatePod).not.toHaveBeenCalled();
  });

  it.each(['idle', 'finished'])('reconciles fresh confirmed %s telemetry without erasing the staged selection', async state => {
    const updatePod = vi.fn().mockResolvedValue(undefined);
    renderHook(() => useAutoClearExpiredLaunch({ pods: [expiredPod], updatePod, deviceByPod: new Map([[expiredPod.id, device(state)]]) }));
    await act(async () => {});
    expect(updatePod).toHaveBeenCalledWith(expiredPod.id, {
      launch_state: 'idle', launched_at: null, launched_by: null, duration_minutes: null, eta_end_at: null, updated_by: 'device-sync',
    });
  });

  it('requires a settled post-launch heartbeat and respects newer active presence', async () => {
    const updatePod = vi.fn().mockResolvedValue(undefined);
    const recentlyLaunched = { ...expiredPod, launched_at: new Date(Date.now() - 5_000).toISOString() };
    const { rerender } = renderHook(({ pod, info }) => useAutoClearExpiredLaunch({ pods: [pod], updatePod, deviceByPod: new Map([[pod.id, info]]) }), {
      initialProps: { pod: recentlyLaunched, info: device() },
    });
    await act(async () => {});
    expect(updatePod).not.toHaveBeenCalled();
    rerender({ pod: expiredPod, info: { ...device(), livePlaybackState: 'playing' } });
    await act(async () => {});
    expect(updatePod).not.toHaveBeenCalled();
    rerender({ pod: expiredPod, info: device('idle', Date.now() + 60_000) });
    await act(async () => {});
    expect(updatePod).not.toHaveBeenCalled();
  });

  it('kiosk schedule changes only the next-wake selection while playback remains active', async () => {
    const updatePod = vi.fn().mockResolvedValue(undefined);
    const pod = { ...expiredPod, kiosk_mode: true, selected_experience: 'Old film' };
    renderHook(() => useAutoExperienceAssign({ pods: [pod], reservations, experiences, operatorName: 'Operator', updatePod, deviceByPod: new Map([[pod.id, device('playing')]]) }));
    await act(async () => {});
    expect(updatePod).toHaveBeenCalledWith(pod.id, { selected_experience: 'Genesis', updated_by: 'auto-kiosk (Operator)' });
  });
});
