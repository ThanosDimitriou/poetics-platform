import { describe, it, expect, vi, beforeEach, onTestFinished } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QrScannerDialog } from '@/components/QrScannerDialog';

vi.mock('html5-qrcode', () => ({
  Html5Qrcode: vi.fn().mockImplementation(() => ({
    start: vi.fn().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
  })),
}));

const mockGetSession = vi.fn();
vi.mock('@/hooks/useOfflineScope', () => ({
  useOfflineScope: () => ({ organizationId: 'org-1', userId: 'operator-1' }),
}));

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getSession: () => mockGetSession(),
    },
  },
}));

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

describe('QrScannerDialog', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetSession.mockResolvedValue({
      data: {
        session: {
          access_token: 'operator-test-token-xyz',
          user: { id: 'operator-1' },
        },
      },
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('renders modal when open is true with mode toggle', () => {
    render(<QrScannerDialog open={true} onOpenChange={vi.fn()} />);

    expect(screen.getByText('Guest Check-in')).toBeDefined();
    expect(screen.getByText(/Scan QR/i)).toBeDefined();
    expect(screen.getByText(/Enter Code/i)).toBeDefined();
  });

  it('does not render dialog content when open is false', () => {
    render(<QrScannerDialog open={false} onOpenChange={vi.fn()} />);
    expect(screen.queryByText('Guest Check-in')).toBeNull();
  });

  it('switches to manual entry mode and enforces 6-digit input', async () => {
    const user = userEvent.setup();
    render(<QrScannerDialog open={true} onOpenChange={vi.fn()} />);

    // Switch to manual mode
    await user.click(screen.getByText(/Enter Code/i));

    const input = screen.getByPlaceholderText('123456');
    const checkinBtn = screen.getByRole('button', { name: /check in/i });

    // Initially disabled
    expect(checkinBtn).toBeDisabled();

    // Type 4 digits - still disabled
    await user.type(input, '1234');
    expect(checkinBtn).toBeDisabled();

    // Type 2 more digits (total 6) - enabled
    await user.type(input, '56');
    expect(checkinBtn).toBeEnabled();
  });

  it('submits manual code to checkin-booking and displays success result', async () => {
    const mockCheckinResult = {
      success: true,
      already_checked_in: false,
      booking: {
        id: 'bk-uuid-001',
        booking_code: '123456',
        guest_name: 'Elena Rostova',
        timeslot: '18:00-18:30',
        experience: 'Genesis Experience',
        pod: 'Pod 2',
        event_name: 'VR Premiere Night',
        event_date: '2026-06-15',
        checked_in_at: '2026-06-15T18:01:00Z',
      },
    };

    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockCheckinResult,
    });
    globalThis.fetch = mockFetch;

    const user = userEvent.setup();
    render(<QrScannerDialog open={true} onOpenChange={vi.fn()} />);

    await user.click(screen.getByText(/Enter Code/i));
    const input = screen.getByPlaceholderText('123456');
    await user.type(input, '123456');

    const checkinBtn = screen.getByRole('button', { name: /check in/i });
    await user.click(checkinBtn);

    // Verify fetch request
    await waitFor(() => {
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    const [url, options] = mockFetch.mock.calls[0];
    expect(url).toContain('/functions/v1/checkin-booking');
    expect(options.method).toBe('POST');
    expect(options.headers['Authorization']).toBe('Bearer operator-test-token-xyz');
    expect(JSON.parse(options.body)).toEqual({ booking_code: '123456', organization_id: 'org-1' });

    // Verify success UI
    expect(await screen.findByText('Checked In!')).toBeDefined();
    expect(screen.getByText('Elena Rostova')).toBeDefined();
    expect(screen.getByText('Genesis Experience')).toBeDefined();
    expect(screen.getByText('Pod 2')).toBeDefined();
    expect(screen.getByText('18:00-18:30')).toBeDefined();
    expect(screen.getByText(/VR Premiere Night/i)).toBeDefined();

    // Reset button exists
    const resetBtn = screen.getByRole('button', { name: /check in another guest/i });
    expect(resetBtn).toBeDefined();

    // Clicking reset takes back to idle state
    await user.click(resetBtn);
    expect(screen.queryByText('Checked In!')).toBeNull();
    expect(screen.getByText(/Scan QR/i)).toBeDefined();
  });

  it('displays already checked-in status if guest was previously checked in', async () => {
    const mockCheckinResult = {
      success: true,
      already_checked_in: true,
      booking: {
        id: 'bk-uuid-002',
        booking_code: '654321',
        guest_name: 'Alex Rivera',
        timeslot: '19:00-19:30',
        experience: 'Test Flight',
        pod: 'Pod 1',
        event_name: 'Demo Day',
        event_date: '2026-06-15',
        checked_in_at: '2026-06-15T18:45:00Z',
      },
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => mockCheckinResult,
    });

    const user = userEvent.setup();
    render(<QrScannerDialog open={true} onOpenChange={vi.fn()} />);

    await user.click(screen.getByText(/Enter Code/i));
    const input = screen.getByPlaceholderText('123456');
    await user.type(input, '654321');
    await user.click(screen.getByRole('button', { name: /check in/i }));

    expect(await screen.findByText('Already Checked In')).toBeDefined();
    expect(screen.getByText('Alex Rivera')).toBeDefined();
    expect(screen.getByText(/Was checked in at/i)).toBeDefined();
  });

  it('displays error message when check-in API fails', async () => {
    const loggedError = vi.spyOn(console, 'error').mockImplementation(() => {});
    onTestFinished(() => loggedError.mockRestore());
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 404,
      json: async () => ({ error: 'Booking not found for this event' }),
    });

    const user = userEvent.setup();
    render(<QrScannerDialog open={true} onOpenChange={vi.fn()} />);

    await user.click(screen.getByText(/Enter Code/i));
    const input = screen.getByPlaceholderText('123456');
    await user.type(input, '999999');
    await user.click(screen.getByRole('button', { name: /check in/i }));

    expect(await screen.findByText('Check-in Failed')).toBeDefined();
    expect(screen.getByText('Booking not found for this event')).toBeDefined();
    expect(loggedError).toHaveBeenCalledExactlyOnceWith(
      'Check-in failed:', expect.objectContaining({ message: 'Booking not found for this event', status: 404 }),
    );

    // Can click Try Again
    const tryAgainBtn = screen.getByRole('button', { name: /try again/i });
    await user.click(tryAgainBtn);
    expect(screen.queryByText('Check-in Failed')).toBeNull();
  });
});
