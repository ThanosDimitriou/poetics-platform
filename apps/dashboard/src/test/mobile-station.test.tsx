import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MobileStationLayout } from '@/components/MobileStationLayout';
import { Pod, SetupRequest } from '@/types/pod';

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

const mockSetupRequests: SetupRequest[] = [
  {
    id: 'req-1',
    pod_id: 'pod-1',
    guest_name: 'Elena Rostova',
    experience: 'Genesis Odyssey',
    notes: 'Language: English',
    status: 'pending',
    requested_at: new Date().toISOString(),
    requested_by: 'Host Alice',
    acknowledged_at: null,
    acknowledged_by: null,
    completed_at: null,
    completed_by: null,
    created_at: new Date().toISOString(),
  },
];

vi.mock('@/hooks/useEvents', () => ({
  useEvents: () => ({
    events: [],
    activeEvent: { id: 'evt-1', name: 'VR Film Festival' },
    loading: false,
  }),
}));

vi.mock('@/hooks/useTimeslots', () => ({
  useTimeslots: () => ({
    reservations: [],
    loading: false,
  }),
}));

vi.mock('@/hooks/usePodPlayback', () => ({
  usePodPlayback: () => null,
}));

vi.mock('@/hooks/usePodDevices', () => ({
  usePodDevice: () => null,
}));

vi.mock('@/components/TimeslotView', () => ({
  TimeslotView: () => <div data-testid="timeslot-view">Timeslot Schedule View</div>,
}));

vi.mock('@/components/QrScannerDialog', () => ({
  QrScannerDialog: ({ open }: { open: boolean }) =>
    open ? <div data-testid="qr-scanner-dialog">QR Scanner Open</div> : null,
}));

describe('MobileStationLayout', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders "All clear" empty state when no setup requests and no active viewers exist', () => {
    render(
      <MobileStationLayout
        pods={mockPods}
        setupRequests={[]}
        completedRequests={[]}
        operatorName="Operator Sam"
        operatorMode="station"
        onPodClick={vi.fn()}
        onManageEvents={vi.fn()}
      />
    );

    expect(screen.getByText('All clear')).toBeDefined();
    expect(screen.getByText('No pending requests')).toBeDefined();
  });

  it('renders pending setup requests with guest name, pod badge, and action buttons', async () => {
    const user = userEvent.setup();
    const onAcknowledgeRequest = vi.fn();
    const onCompleteRequest = vi.fn();

    render(
      <MobileStationLayout
        pods={mockPods}
        setupRequests={mockSetupRequests}
        completedRequests={[]}
        operatorName="Operator Sam"
        operatorMode="station"
        onPodClick={vi.fn()}
        onAcknowledgeRequest={onAcknowledgeRequest}
        onCompleteRequest={onCompleteRequest}
        onManageEvents={vi.fn()}
      />
    );

    expect(screen.getByText('Elena Rostova')).toBeDefined();
    expect(screen.getByText('Pod Alpha')).toBeDefined();
    expect(screen.getByText('Genesis Odyssey')).toBeDefined();
    expect(screen.getByText('"Language: English"')).toBeDefined();

    // Action button "On It"
    const onItBtn = screen.getByRole('button', { name: /On It/i });
    await user.click(onItBtn);
    expect(onAcknowledgeRequest).toHaveBeenCalledWith('req-1');

    // Action button "Done"
    const doneBtn = screen.getByRole('button', { name: /Done/i });
    await user.click(doneBtn);
    expect(onCompleteRequest).toHaveBeenCalledWith('req-1');
  });

  it('switches to the Pods tab and allows clicking a pod card', async () => {
    const user = userEvent.setup();
    const onPodClick = vi.fn();

    render(
      <MobileStationLayout
        pods={mockPods}
        setupRequests={[]}
        completedRequests={[]}
        operatorName="Operator Sam"
        operatorMode="station"
        onPodClick={onPodClick}
        onManageEvents={vi.fn()}
      />
    );

    // Click the bottom navigation "Pods" tab
    const podsTab = screen.getByRole('button', { name: /Pods/i });
    await user.click(podsTab);

    // Verify pods list is shown
    expect(screen.getByText('Pod Alpha')).toBeDefined();
    expect(screen.getByText('Pod Beta')).toBeDefined();

    // Click on Pod Alpha card
    await user.click(screen.getByText('Pod Alpha'));
    expect(onPodClick).toHaveBeenCalledWith(mockPods[0]);
  });

  it('switches to the Schedule tab and renders TimeslotView', async () => {
    const user = userEvent.setup();

    render(
      <MobileStationLayout
        pods={mockPods}
        setupRequests={[]}
        completedRequests={[]}
        operatorName="Operator Sam"
        operatorMode="station"
        onPodClick={vi.fn()}
        onManageEvents={vi.fn()}
      />
    );

    const scheduleTab = screen.getByRole('button', { name: /Schedule/i });
    await user.click(scheduleTab);

    expect(screen.getByTestId('timeslot-view')).toBeDefined();
  });

  it('switches to the Check-in tab and opens QR scanner dialog', async () => {
    const user = userEvent.setup();

    render(
      <MobileStationLayout
        pods={mockPods}
        setupRequests={[]}
        completedRequests={[]}
        operatorName="Operator Sam"
        operatorMode="station"
        onPodClick={vi.fn()}
        onManageEvents={vi.fn()}
      />
    );

    const checkinTab = screen.getByRole('button', { name: /Check-in/i });
    await user.click(checkinTab);

    expect(screen.getByText('Code Check-in')).toBeDefined();

    const openCheckinBtn = screen.getByRole('button', { name: /Open Check-in/i });
    await user.click(openCheckinBtn);

    expect(screen.getByTestId('qr-scanner-dialog')).toBeDefined();
  });
});
