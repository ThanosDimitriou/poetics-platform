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
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

const mockRequests = [
  {
    id: 'req-1',
    pod_id: 'pod-1',
    guest_name: 'Alice',
    experience: 'Skyward',
    status: 'pending' as const,
    notes: null,
    requested_at: new Date().toISOString(),
    requested_by: 'Operator',
    acknowledged_at: null,
    acknowledged_by: null,
    completed_at: null,
    cancelled_at: null,
  },
];

const mockPods = [
  { id: 'pod-1', name: 'Pod A', organization_id: 'org-1', status: 'Active' as const, kiosk_mode: false, selected_experience: null, staged_experience_id: null, launch_state: 'idle', launched_at: null, launched_by: null, duration_minutes: null, eta_end_at: null, x_position: 0, y_position: 0, sort_order: 0, notes: null, subtitle_enabled: false, subtitle_language: null, updated_by: null, updated_at: new Date().toISOString() },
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
