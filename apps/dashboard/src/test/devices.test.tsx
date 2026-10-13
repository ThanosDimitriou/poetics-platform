import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DevicesPage } from '@/components/DevicesPage';
import { Pod } from '@/types/pod';

const mockPods: Pod[] = [
  {
    id: 'pod-1',
    name: 'Pod Alpha',
    pod_code: 'P01',
    status: 'Active',
    sort_order: 1,
    kiosk_mode: false,
    selected_experience: '',
    staged_experience_id: null,
    launch_state: 'idle',
    launch_requested_at: null,
    launched_at: null,
    launched_by: null,
    duration_minutes: null,
    eta_end_at: null,
    last_experience_change_at: null,
    last_experience_change_by: null,
    headset_serial: null,
    in_service_since: null,
    health_status: null,
    x_position: 10,
    y_position: 10,
    notes: '',
    subtitle_enabled: false,
    subtitle_language: null,
    updated_by: 'system',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'pod-2',
    name: 'Pod Beta',
    pod_code: 'P02',
    status: 'Active',
    sort_order: 2,
    kiosk_mode: false,
    selected_experience: '',
    staged_experience_id: null,
    launch_state: 'idle',
    launch_requested_at: null,
    launched_at: null,
    launched_by: null,
    duration_minutes: null,
    eta_end_at: null,
    last_experience_change_at: null,
    last_experience_change_by: null,
    headset_serial: null,
    in_service_since: null,
    health_status: null,
    x_position: 20,
    y_position: 20,
    notes: '',
    subtitle_enabled: false,
    subtitle_language: null,
    updated_by: 'system',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const mockDevices = [
  {
    id: 'dev-1',
    pod_id: 'pod-1',
    serial: '340YC10GB407GF',
    model: 'quest_3',
    firmware_version: 'v69.0',
    pair_code: null,
    paired_at: '2026-06-15T12:00:00Z',
    last_seen_at: new Date().toISOString(), // online
    status: 'online',
  },
];

const mockTelemetry = [
  {
    device_id: 'dev-1',
    battery_percent: 85,
    is_charging: true,
    playback_state: 'playing',
    heartbeat_at: new Date().toISOString(),
    organization_id: 'org-1',
  },
];

const mockAddPod = vi.fn();
const mockUpdatePod = vi.fn();
const mockDeletePod = vi.fn();
const mockGetNextPodCode = vi.fn().mockReturnValue('P03');
let currentPods = [...mockPods];

vi.mock('@/hooks/useOrganization', () => ({
  useOrganizationId: () => 'org-1',
}));

vi.mock('@/hooks/usePods', () => ({
  usePods: () => ({
    pods: currentPods,
    addPod: mockAddPod,
    updatePod: mockUpdatePod,
    deletePod: mockDeletePod,
    getNextPodCode: mockGetNextPodCode,
    loading: false,
  }),
}));

vi.mock('@/hooks/usePodPlayback', () => ({
  usePodPlayback: () => ({
    isActive: true,
    phase: 'playing',
    experienceName: 'Genesis',
  }),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({
    toast: vi.fn(),
  }),
}));

const mockSelect = vi.fn();
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: (table: string) => ({
      select: () => {
        const query = {
          eq: () => query,
          is: () => query,
          then: (resolve: (value: unknown) => void) => resolve({
            data: table === 'pod_devices' ? mockDevices : table === 'pod_device_telemetry' ? mockTelemetry : [], error: null,
          }),
        };
        return query;
      },
      insert: vi.fn().mockResolvedValue({ error: null }),
      update: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
      delete: vi.fn().mockReturnValue({
        eq: vi.fn().mockResolvedValue({ error: null }),
      }),
    }),
    channel: () => ({
      on: () => ({
        on: () => ({
          subscribe: () => ({}),
        }),
      }),
    }),
    removeChannel: vi.fn(),
  },
}));

describe('DevicesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    currentPods = [...mockPods];
  });

  it('renders header, add pod button, and listed pods with device details', async () => {
    render(<DevicesPage />);

    expect(screen.getByText('Pods')).toBeDefined();
    expect(screen.getByRole('button', { name: /add pod/i })).toBeDefined();

    // Wait for devices to finish loading
    await waitFor(() => {
      expect(screen.queryByText(/loading devices/i)).toBeNull();
    });

    // Pod Alpha and Pod Beta
    expect(screen.getByText('Pod Alpha')).toBeDefined();
    expect(screen.getByText('Pod Beta')).toBeDefined();

    // Device telemetry on Pod Alpha
    expect(screen.getByText(/Quest 3/i)).toBeDefined();
    expect(screen.getByText(/340YC10GB407GF/i)).toBeDefined();
    expect(screen.getByText(/85% ⚡/i)).toBeDefined();

    // Pod Beta has no paired headset, shows "Pair headset" button
    expect(screen.getByRole('button', { name: /pair headset/i })).toBeDefined();
  });

  it('shows empty state when no pods exist', async () => {
    currentPods = [];
    // Empty-state UI has no loading indicator; flush the resolved device and
    // telemetry requests inside act before asserting or tearing down the view.
    await act(async () => {
      render(<DevicesPage />);
    });
    expect(screen.getByText('No pods yet. Add your first pod above.')).toBeInTheDocument();
  });

  it('opens add pod dialog and triggers getNextPodCode', async () => {
    const user = userEvent.setup();
    render(<DevicesPage />);

    const addPodBtn = screen.getByRole('button', { name: /add pod/i });
    await user.click(addPodBtn);

    expect(await screen.findByText('Add a new pod')).toBeDefined();
    expect(mockGetNextPodCode).toHaveBeenCalled();
  });

  it('opens pair headset dialog when clicking Pair headset button on an unpaired pod', async () => {
    const user = userEvent.setup();
    render(<DevicesPage />);

    await waitFor(() => {
      expect(screen.queryByText(/loading devices/i)).toBeNull();
    });

    const pairBtn = screen.getByRole('button', { name: /pair headset/i });
    await user.click(pairBtn);

    // Dialog title
    expect(await screen.findByText(/Pair headset to Pod Beta/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /generate code/i })).toBeDefined();
  });
});
