import { act, renderHook } from '@testing-library/react';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { enqueueDeviceCommandForPod } from '@/lib/deviceCommands';
import { usePodControlActions } from '@/hooks/usePodControlActions';
import { usePodActions } from '@/hooks/usePodActions';
import { useSetupRequestActions } from '@/hooks/useSetupRequestActions';
import type { Pod } from '@/types/pod';
import type { Experience } from '@/hooks/useExperiences';
import { enqueueOfflineMutation } from '@/lib/offlineQueue';

const mocks = vi.hoisted(() => ({ from: vi.fn(), broadcast: vi.fn(), toast: vi.fn(), org: 'org-1' as string | null }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from } }));
vi.mock('@/hooks/usePodLiveChannel', () => ({ broadcastDeviceCommand: mocks.broadcast }));
vi.mock('@/hooks/useOrganization', () => ({ useOrganizationId: () => mocks.org }));
vi.mock('@/hooks/useOfflineScope', () => ({ useOfflineScope: () => ({ organizationId: mocks.org, userId: 'operator' }) }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));

const pod = { id: 'pod-1', name: 'Pod One', subtitle_enabled: true, subtitle_language: 'en' } as Pod;
const experience = { id: 'exp-1', name: 'Genesis', duration_minutes: 5, duration_seconds: 10, video_file_name: 'Genesis.mp4' } as Experience;

function query(result: unknown) {
  return { select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(), not: vi.fn().mockReturnThis(),
    insert: vi.fn().mockReturnThis(), maybeSingle: vi.fn().mockResolvedValue(result) };
}

let device: ReturnType<typeof query>;
let command: ReturnType<typeof query>;

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.org = 'org-1';
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  device = query({ data: { id: 'device-1', organization_id: 'org-1' }, error: null });
  command = query({ data: { id: 'command-1' }, error: null });
  mocks.from.mockImplementation((table: string) => table === 'pod_devices' ? device : table === 'pod_device_commands' ? command : query({ data: null, error: null }));
  mocks.broadcast.mockResolvedValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('durable device command delivery', () => {
  it('rejects lookup errors rather than treating them as unpaired', async () => {
    device.maybeSingle.mockResolvedValue({ data: null, error: { message: 'lookup denied' } });
    await expect(enqueueDeviceCommandForPod(pod.id, 'stop', {}, 'Operator', 'org-1')).rejects.toThrow('lookup denied');
    expect(command.insert).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('rejects insert errors without broadcasting or changing pod launch state', async () => {
    command.maybeSingle.mockResolvedValue({ data: null, error: { message: 'insert denied' } });
    const updatePod = vi.fn();
    const { result } = renderHook(() => usePodControlActions('Operator', updatePod));
    await expect(result.current.launch(pod, experience)).rejects.toThrow('insert denied');
    expect(updatePod).not.toHaveBeenCalled();
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('refuses launch before any command insertion when this pod has unsynchronized changes', async () => {
    enqueueOfflineMutation({ organizationId: 'org-1', userId: 'operator' }, 'pod_update', pod.id, { notes: 'Pending edit' });
    const updatePod = vi.fn();
    const { result } = renderHook(() => usePodControlActions('Operator', updatePod));
    await expect(result.current.launch(pod, experience)).rejects.toThrow(/pending changes/);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(updatePod).not.toHaveBeenCalled();
  });

  it('requires confirmed persistence and an active organization', async () => {
    await expect(enqueueDeviceCommandForPod(pod.id, 'stop', {}, 'Operator', null)).rejects.toThrow('organization');
    expect(mocks.from).not.toHaveBeenCalled();
    command.maybeSingle.mockResolvedValue({ data: null, error: null });
    await expect(enqueueDeviceCommandForPod(pod.id, 'stop', {}, 'Operator', 'org-1')).rejects.toThrow('confirmed');
    expect(mocks.broadcast).not.toHaveBeenCalled();
  });

  it('filters the device by active organization and inserts before broadcasting', async () => {
    let resolveInsert!: (value: unknown) => void;
    command.maybeSingle.mockReturnValue(new Promise(resolve => { resolveInsert = resolve; }));
    const pending = enqueueDeviceCommandForPod(pod.id, 'pause', {}, 'Operator', 'org-1');
    await vi.waitFor(() => expect(command.insert).toHaveBeenCalled());
    expect(device.eq).toHaveBeenCalledWith('organization_id', 'org-1');
    expect(device.is).toHaveBeenCalledWith('retired_at', null);
    expect(mocks.broadcast).not.toHaveBeenCalled();
    resolveInsert({ data: { id: 'command-1' }, error: null });
    await expect(pending).resolves.toEqual({ status: 'queued', commandId: 'command-1' });
    expect(command.insert).toHaveBeenCalledWith([expect.objectContaining({ organization_id: 'org-1', device_id: 'device-1' })]);
    expect(mocks.broadcast).toHaveBeenCalledWith('device-1', 'command-1', 'pause', {});
  });

  it('keeps a durable command successful if the best-effort broadcast rejects', async () => {
    mocks.broadcast.mockRejectedValue(new Error('socket unavailable'));
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(enqueueDeviceCommandForPod(pod.id, 'pause', {}, 'Operator', 'org-1')).resolves.toMatchObject({ status: 'queued' });
  });

  it('returns an explicit unpaired outcome for online manual bookkeeping', async () => {
    device.maybeSingle.mockResolvedValue({ data: null, error: null });
    const updatePod = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => usePodControlActions('Operator', updatePod));
    await expect(result.current.launch(pod, experience)).resolves.toEqual({ status: 'unpaired' });
    expect(updatePod).toHaveBeenCalledOnce();
    expect(command.insert).not.toHaveBeenCalled();
  });

  it('rejects every offline control before querying or changing pod state', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const updatePod = vi.fn();
    const { result } = renderHook(() => usePodControlActions('Operator', updatePod));
    for (const action of [() => result.current.launch(pod, experience), () => result.current.stop(pod), () => result.current.pause(pod), () => result.current.resume(pod), () => result.current.setVolume(pod, 50)]) {
      await expect(action()).rejects.toThrow('offline');
    }
    expect(mocks.from).not.toHaveBeenCalled();
    expect(updatePod).not.toHaveBeenCalled();
  });

  it('waits for pod persistence and explains partial delivery if it fails', async () => {
    const updatePod = vi.fn().mockRejectedValue(new Error('write failed'));
    const { result } = renderHook(() => usePodControlActions('Operator', updatePod));
    await expect(result.current.launch(pod, experience)).rejects.toThrow('Launch command queued, but pod status could not be saved');
    expect(mocks.broadcast).toHaveBeenCalledOnce();
  });

  it('contains timeslot caller failures and never emits a launch-success toast', async () => {
    command.maybeSingle.mockResolvedValue({ data: null, error: { message: 'write denied' } });
    const { result } = renderHook(() => usePodActions({ pods: [pod], experiences: [experience], operatorName: 'Operator', updatePod: vi.fn() }));
    await act(async () => { await result.current.handleLaunchFromTimeslot(pod.id, 'Guest', experience.name); });
    expect(mocks.toast).toHaveBeenCalledOnce();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: expect.stringContaining('write denied') }));
  });

  it('does not announce a launch while persistence is pending', async () => {
    let resolveInsert!: (value: unknown) => void;
    command.maybeSingle.mockReturnValue(new Promise(resolve => { resolveInsert = resolve; }));
    const updatePod = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => usePodActions({ pods: [pod], experiences: [experience], operatorName: 'Operator', updatePod }));
    const pending = result.current.handleLaunchFromTimeslot(pod.id, 'Guest', experience.name);
    await vi.waitFor(() => expect(command.insert).toHaveBeenCalled());
    expect(mocks.toast).not.toHaveBeenCalled();
    expect(updatePod).not.toHaveBeenCalled();
    resolveInsert({ data: { id: 'command-1' }, error: null });
    await act(async () => { await pending; });
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Launch requested' }));
  });

  it('contains metadata persistence rejection at the event-handler boundary', async () => {
    const updatePod = vi.fn().mockRejectedValue(new Error('position write denied'));
    const { result } = renderHook(() => usePodActions({ pods: [pod], experiences: [experience], operatorName: 'Operator', updatePod }));
    await expect(result.current.handleUpdatePosition(pod.id, 4, 5)).resolves.toBe(false);
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'position write denied' }));
  });

  it('marks setup complete offline without inventing playback or sending a command', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    const updatePod = vi.fn();
    const completeRequest = vi.fn().mockImplementation(() => {
      enqueueOfflineMutation({ organizationId: 'org-1', userId: 'operator' }, 'setup_request_status', 'request-1', { status: 'completed' });
      return Promise.resolve();
    });
    const { result } = renderHook(() => useSetupRequestActions({ pods: [pod], experiences: [experience], setupRequests: [], operatorName: 'Operator', updatePod, completeRequest, createRequest: vi.fn(), acknowledgeRequest: vi.fn(), cancelRequest: vi.fn() }));
    await act(async () => { await result.current.handleCompleteRequest('request-1'); });
    expect(completeRequest).toHaveBeenCalledWith('request-1', 'Operator');
    expect(updatePod).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Setup change saved on this station', description: expect.stringContaining('No headset launch was sent') }));
  });

  it('contains setup completion rejection without announcing completion', async () => {
    const { result } = renderHook(() => useSetupRequestActions({ pods: [pod], experiences: [experience], setupRequests: [], operatorName: 'Operator', updatePod: vi.fn(), completeRequest: vi.fn().mockRejectedValue(new Error('completion denied')), createRequest: vi.fn(), acknowledgeRequest: vi.fn(), cancelRequest: vi.fn() }));
    await expect(result.current.handleCompleteRequest('request-1')).resolves.toBeUndefined();
    expect(mocks.toast).toHaveBeenCalledOnce();
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive', description: 'completion denied' }));
  });
});
