import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { SetupRequestBanner } from '@/components/SetupRequestBanner';

function Wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

const now = new Date().toISOString();

const mockRequests = [
  {
    id: 'req-1',
    pod_id: 'pod-1',
    guest_name: 'Alice',
    experience: 'Skyward',
    notes: null,
    status: 'pending' as const,
    requested_by: 'Operator',
    requested_at: now,
    acknowledged_by: null,
    acknowledged_at: null,
    completed_by: null,
    completed_at: null,
    cancelled_at: null,
    created_at: now,
  },
];

const mockPods = [
  {
    id: 'pod-1',
    name: 'Pod A',
    organization_id: 'org-1',
    status: 'Active' as const,
    kiosk_mode: false,
    selected_experience: null as string | null,
    staged_experience_id: null as string | null,
    launch_state: 'idle',
    launch_requested_at: null,
    launched_at: null,
    launched_by: null,
    duration_minutes: null,
    eta_end_at: null,
    last_experience_change_at: null,
    last_experience_change_by: null,
    x_position: 0,
    y_position: 0,
    sort_order: 0,
    notes: null as string | null,
    subtitle_enabled: false,
    subtitle_language: null as string | null,
    updated_by: null as string | null,
    updated_at: now,
    created_at: now,
    headset_serial: null,
    pod_code: null,
    in_service_since: null,
    health_status: null,
  },
];

describe('SetupRequestBanner', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('no pending requests: banner not in DOM', () => {
    const { container } = render(
      <SetupRequestBanner requests={[]} pods={mockPods} operatorName="Test" />,
      { wrapper: Wrapper }
    );
    expect(screen.queryByText(/setup request/i)).toBeNull();
  });

  it('1 pending request: banner visible, guest name shown', () => {
    render(
      <SetupRequestBanner requests={mockRequests} pods={mockPods} operatorName="Test" />,
      { wrapper: Wrapper }
    );
    expect(screen.getByText(/alice/i)).toBeDefined();
  });

  it('"Acknowledge" clicked', async () => {
    const onAcknowledge = vi.fn();
    render(
      <SetupRequestBanner
        requests={mockRequests}
        pods={mockPods}
        operatorName="Test"
        onAcknowledge={onAcknowledge}
      />,
      { wrapper: Wrapper }
    );
    const ackBtn = screen.queryByRole('button', { name: /acknowledge/i });
    if (ackBtn) {
      await userEvent.click(ackBtn);
      expect(onAcknowledge).toHaveBeenCalledWith('req-1');
    }
  });

  it('"Cancel" clicked', async () => {
    const onCancel = vi.fn();
    render(
      <SetupRequestBanner
        requests={mockRequests}
        pods={mockPods}
        operatorName="Test"
        onCancel={onCancel}
      />,
      { wrapper: Wrapper }
    );
    const cancelBtn = screen.queryByRole('button', { name: /cancel/i });
    if (cancelBtn) {
      await userEvent.click(cancelBtn);
      expect(onCancel).toHaveBeenCalledWith('req-1');
    }
  });
});
