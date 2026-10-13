import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { issueDevicePairCode } from '@/lib/devicePairing';
import { DevicesPage } from '@/components/DevicesPage';
import { DeviceManagement } from '@/components/settings/DeviceManagement';
import type { Pod } from '@/types/pod';

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), insert: vi.fn(), update: vi.fn(), toast: vi.fn(), devices: [] as Record<string, unknown>[] }));
const pod = { id: 'pod-1', name: 'Pod One', updated_at: new Date().toISOString() } as Pod;
vi.mock('@/hooks/useOrganization', () => ({ useOrganizationId: () => 'org-1' }));
vi.mock('@/hooks/usePods', () => ({ usePods: () => ({ pods: [pod], addPod: vi.fn(), updatePod: vi.fn(), deletePod: vi.fn(), getNextPodCode: vi.fn() }) }));
vi.mock('@/hooks/usePodPlayback', () => ({ usePodPlayback: () => null }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  rpc: mocks.rpc,
  from: (table: string) => {
    let operationalOnly = false;
    const query = { select: () => query, eq: () => query, order: () => query,
      is: (column: string, value: unknown) => { operationalOnly = column === 'retired_at' && value === null; return query; }, insert: mocks.insert, update: mocks.update,
      then: (resolve: (data: unknown) => unknown) => Promise.resolve({ data: table === 'pod_devices'
        ? mocks.devices.filter(device => !operationalOnly || device.retired_at == null)
        : table === 'pods' ? [pod] : [], error: null }).then(resolve) };
    return query;
  },
  channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
  removeChannel: vi.fn(),
} }));
function issued() { return { data: { status: 'issued', pair_code: 'A1B2C3D4', expires_at: new Date(Date.now() + 600_000).toISOString() }, error: null }; }
beforeEach(() => {
  vi.clearAllMocks(); mocks.devices = [];
  mocks.rpc.mockResolvedValue(issued());
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
});
afterEach(() => vi.restoreAllMocks());

describe('secure server-issued device pairing', () => {
  it('requires scope/connection and forwards only org, pod, model and device context', async () => {
    await expect(issueDevicePairCode(null, pod.id, 'quest_3')).rejects.toThrow('organization');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await expect(issueDevicePairCode('org-1', pod.id, 'quest_3')).rejects.toThrow('connection');
    expect(mocks.rpc).not.toHaveBeenCalled();
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    await expect(issueDevicePairCode('org-1', pod.id, 'quest_3')).resolves.toMatchObject({ code: 'A1B2C3D4' });
    expect(mocks.rpc).toHaveBeenCalledWith('issue_device_pair_code', { p_organization_id: 'org-1', p_pod_id: pod.id, p_model: 'quest_3', p_device_id: null });
    expect(mocks.insert).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
  });

  it('surfaces denial/throttling and never accepts the legacy six-digit contract', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'administrator required' } });
    await expect(issueDevicePairCode('org-1', null, 'quest_3')).rejects.toThrow('administrator');
    mocks.rpc.mockResolvedValueOnce({ data: { status: 'throttled' }, error: null });
    await expect(issueDevicePairCode('org-1', null, 'quest_3')).rejects.toThrow('one minute');
    mocks.rpc.mockResolvedValueOnce({ ...issued(), data: { ...issued().data, pair_code: '123456' } });
    await expect(issueDevicePairCode('org-1', null, 'quest_3')).rejects.toThrow('could not be issued');
  });

  it('DevicesPage re-pair waits for server issuance and never detaches the current headset', async () => {
    mocks.devices = [{ id: 'existing-device', pod_id: pod.id, paired_at: new Date().toISOString(), model: 'quest_3', last_seen_at: null, status: 'offline' }];
    let resolve!: (result: ReturnType<typeof issued>) => void;
    mocks.rpc.mockReturnValue(new Promise(done => { resolve = done; }));
    render(<DevicesPage />);
    const user = userEvent.setup();
    await screen.findByText('Pod One');
    await user.click(screen.getByRole('button', { name: '' }));
    await user.click(screen.getByRole('menuitem', { name: 'Re-pair headset' }));
    await user.click(screen.getByRole('button', { name: 'Generate code' }));
    expect(screen.queryByText('A1B2C3D4')).not.toBeInTheDocument();
    expect(mocks.update).not.toHaveBeenCalled(); expect(mocks.insert).not.toHaveBeenCalled();
    await act(async () => { resolve(issued()); });
    expect(await screen.findByText('A1B2C3D4')).toBeInTheDocument();
    expect(screen.getByText(/Codes expire after 10 minutes/)).toBeInTheDocument();
  });

  it('settings pairing uses the same server-issued eight-character format', async () => {
    render(<DeviceManagement organizationId="org-1" />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Pair headset' }));
    await user.click(screen.getByRole('button', { name: 'Generate code' }));
    await waitFor(() => expect(screen.getByText('A1B2C3D4')).toBeInTheDocument());
    expect(mocks.rpc).toHaveBeenCalledWith('issue_device_pair_code', expect.objectContaining({ p_organization_id: 'org-1', p_pod_id: null }));
    expect(mocks.insert).not.toHaveBeenCalled(); expect(mocks.update).not.toHaveBeenCalled();
  });

  it('operational settings hide retired audit rows after replacement', async () => {
    mocks.devices = [
      { id: 'retired-device', pod_id: null, serial: 'Historical headset', retired_at: new Date().toISOString(), status: 'retired', paired_at: new Date().toISOString(), model: 'quest_3' },
      { id: 'replacement', pod_id: pod.id, serial: 'Current headset', retired_at: null, status: 'online', paired_at: new Date().toISOString(), model: 'quest_3' },
    ];
    render(<DeviceManagement organizationId="org-1" />);
    expect(await screen.findByText('Current headset')).toBeInTheDocument();
    expect(screen.queryByText('Historical headset')).not.toBeInTheDocument();
  });
});
