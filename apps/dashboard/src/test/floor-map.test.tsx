import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FloorMapView } from '@/components/FloorMapView';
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
    x_position: 15,
    y_position: 25,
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
    x_position: 60,
    y_position: 70,
    notes: '',
    subtitle_enabled: false,
    subtitle_language: null,
    updated_by: 'system',
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const mockSaveDimensions = vi.fn();
let mockDimensions = { widthM: 8, lengthM: 5 };

vi.mock('@/hooks/useFloorDimensions', () => ({
  AREA_PER_POD_M2: 2.5,
  useFloorDimensions: () => ({
    dimensions: mockDimensions,
    save: mockSaveDimensions,
    isSaving: false,
  }),
}));

vi.mock('@/hooks/usePodCountdown', () => ({
  usePodCountdown: () => null,
}));

vi.mock('@/hooks/usePodPlayback', () => ({
  usePodPlayback: () => null,
}));

vi.mock('@/hooks/usePodDevices', () => ({
  usePodDevice: () => null,
}));

vi.mock('@/lib/exportFloorMap', () => ({
  exportFloorMapPng: vi.fn(),
  exportFloorMapPdf: vi.fn(),
}));

describe('FloorMapView', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDimensions = { widthM: 8, lengthM: 5 };
  });

  it('renders floor map header with room dimensions, area, and capacity', () => {
    const onPodClick = vi.fn();
    const onUpdatePosition = vi.fn();

    render(
      <FloorMapView
        pods={mockPods}
        onPodClick={onPodClick}
        onUpdatePosition={onUpdatePosition}
        operatorMode="central"
        operatorName="Alice"
      />
    );

    expect(screen.getByRole('heading', { name: /Floor Map/i })).toBeDefined();
    // 8m × 5m · 40.0 m² · 2/16 pods (2.5 m² each)
    expect(screen.getByText(/8m × 5m/)).toBeDefined();
    expect(screen.getByText(/40\.0 m²/)).toBeDefined();
    expect(screen.getByText(/2\/16 pods/)).toBeDefined();
  });

  it('renders pod markers on the floor map and handles pod click', async () => {
    const user = userEvent.setup();
    const onPodClick = vi.fn();
    const onUpdatePosition = vi.fn();

    render(
      <FloorMapView
        pods={mockPods}
        onPodClick={onPodClick}
        onUpdatePosition={onUpdatePosition}
        operatorMode="central"
        operatorName="Alice"
      />
    );

    expect(screen.getByText('Pod Alpha')).toBeDefined();
    expect(screen.getByText('Pod Beta')).toBeDefined();

    // Clicking a pod invokes onPodClick
    await user.click(screen.getByText('Pod Alpha'));
    expect(onPodClick).toHaveBeenCalledWith(mockPods[0]);
  });

  it('toggles Positioning Mode and reveals editing tools and snap controls', async () => {
    const user = userEvent.setup();
    const onPodClick = vi.fn();
    const onUpdatePosition = vi.fn();

    render(
      <FloorMapView
        pods={mockPods}
        onPodClick={onPodClick}
        onUpdatePosition={onUpdatePosition}
        operatorMode="central"
        operatorName="Alice"
      />
    );

    // Initial state: Lock positions button shown
    const lockBtn = screen.getByRole('button', { name: /Lock Positions/i });
    expect(lockBtn).toBeDefined();

    // Toggle positioning mode on
    await user.click(lockBtn);

    // Now editMode is active: button text changes to Positioning Mode
    expect(screen.getByRole('button', { name: /Positioning Mode/i })).toBeDefined();
    // Snap button should appear in central edit mode
    expect(screen.getByRole('button', { name: /Toggle snap to grid/i })).toBeDefined();
    // Hint text should appear
    expect(screen.getByText(/Drag stations to reposition/i)).toBeDefined();
  });

  it('controls zoom with zoom-in, zoom-out, and reset zoom buttons', async () => {
    const user = userEvent.setup();
    const onPodClick = vi.fn();
    const onUpdatePosition = vi.fn();

    render(
      <FloorMapView
        pods={mockPods}
        onPodClick={onPodClick}
        onUpdatePosition={onUpdatePosition}
        operatorMode="station"
        operatorName="Bob"
      />
    );

    const zoomResetBtn = screen.getByRole('button', { name: /Reset zoom/i });
    expect(zoomResetBtn.textContent).toBe('100%');

    const zoomInBtn = screen.getByRole('button', { name: /Zoom in/i });
    await user.click(zoomInBtn);
    expect(zoomResetBtn.textContent).toBe('125%');

    const zoomOutBtn = screen.getByRole('button', { name: /Zoom out/i });
    await user.click(zoomOutBtn);
    expect(zoomResetBtn.textContent).toBe('100%');
  });

  it('allows editing room dimensions and committing changes in central mode', async () => {
    const user = userEvent.setup();
    const onPodClick = vi.fn();
    const onUpdatePosition = vi.fn();

    render(
      <FloorMapView
        pods={mockPods}
        onPodClick={onPodClick}
        onUpdatePosition={onUpdatePosition}
        operatorMode="central"
        operatorName="Alice"
      />
    );

    const widthInput = screen.getAllByRole('spinbutton')[0];
    await user.clear(widthInput);
    await user.type(widthInput, '12');

    // The "Apply" button appears when dimensions are dirty
    const applyBtn = screen.getByRole('button', { name: /Apply/i });
    await user.click(applyBtn);

    expect(mockSaveDimensions).toHaveBeenCalledWith({
      widthM: 12,
      lengthM: 5,
    });
  });

  it('displays over-capacity warning when pods exceed room capacity', () => {
    // 2m x 2m = 4m2 -> capacity = floor(4 / 2.5) = 1 pod
    mockDimensions = { widthM: 2, lengthM: 2 };

    render(
      <FloorMapView
        pods={mockPods} // 2 pods
        onPodClick={vi.fn()}
        onUpdatePosition={vi.fn()}
        operatorMode="central"
        operatorName="Alice"
      />
    );

    expect(screen.getByText(/2 pods exceed capacity of 1/i)).toBeDefined();
  });
});
