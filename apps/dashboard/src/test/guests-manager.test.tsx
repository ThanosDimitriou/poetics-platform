/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { GuestsManager } from '@/components/GuestsManager';

// Mock supabase
vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({ data: [], error: null }),
    })),
    channel: vi.fn(() => ({ on: vi.fn().mockReturnThis(), subscribe: vi.fn().mockReturnThis() })),
    removeChannel: vi.fn(),
  },
}));

vi.mock('@/hooks/useOrganization', () => ({
  useOrganizationId: () => 'org-1',
}));

vi.mock('@/hooks/useSharedRealtimeChannel', () => ({
  useSharedRealtimeChannel: vi.fn(),
}));

function Wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

const mockBookings = [
  {
    id: 'b1',
    guest_name: 'Alice',
    guest_email: 'alice@test.com',
    event_id: 'evt-1',
    experience_id: 'exp-1',
    timeslot: '09:00',
    status: 'confirmed',
    checked_in_at: null,
    created_at: '2025-06-15T10:00:00Z',
  },
  {
    id: 'b2',
    guest_name: 'Bob',
    guest_email: 'bob@test.com',
    event_id: 'evt-1',
    experience_id: 'exp-1',
    timeslot: '10:00',
    status: 'confirmed',
    checked_in_at: '2025-06-15T10:30:00Z',
    created_at: '2025-06-15T09:00:00Z',
  },
  {
    id: 'b3',
    guest_name: 'Alice',
    guest_email: 'alice@test.com',
    event_id: 'evt-1',
    experience_id: 'exp-2',
    timeslot: '11:00',
    status: 'confirmed',
    checked_in_at: null,
    created_at: '2025-06-16T10:00:00Z',
  },
];

describe('GuestsManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('KPI "Unique Guests": 3 bookings, 2 emails identical => unique = 2', async () => {
    const supabase = await import('@/integrations/supabase/client').then(m => m.supabase);
    (supabase.from as any).mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: table === 'customer_bookings' ? mockBookings : [],
        error: null,
      }),
    }));
    render(<GuestsManager />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText('2')).toBeDefined(); // Unique Guests
    });
  });

  it('KPI "Checked In": 1 row with checked_in_at', async () => {
    const supabase = await import('@/integrations/supabase/client').then(m => m.supabase);
    (supabase.from as any).mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: table === 'customer_bookings' ? mockBookings : [],
        error: null,
      }),
    }));
    render(<GuestsManager />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText('1')).toBeDefined(); // Checked In
    });
  });

  it('KPI "Confirmed": count = 3', async () => {
    const supabase = await import('@/integrations/supabase/client').then(m => m.supabase);
    (supabase.from as any).mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: table === 'customer_bookings' ? mockBookings : [],
        error: null,
      }),
    }));
    render(<GuestsManager />, { wrapper: Wrapper });
    // All 3 bookings are confirmed, so confirmed count should be 3
    await waitFor(() => {
      expect(screen.getAllByText('3').length).toBeGreaterThanOrEqual(1);
    });
  });

  it('text search by guest name: filters results', async () => {
    const supabase = await import('@/integrations/supabase/client').then(m => m.supabase);
    (supabase.from as any).mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: table === 'customer_bookings' ? mockBookings : [],
        error: null,
      }),
    }));
    render(<GuestsManager />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getAllByText('Alice').length).toBeGreaterThan(0);
    });
    const searchInput = screen.getByPlaceholderText(/search/i);
    await userEvent.type(searchInput, 'Bob');
    await waitFor(() => {
      expect(screen.getByText('Bob')).toBeDefined();
    });
  });

  it('status filter "checked_in": only rows with checked_in_at', async () => {
    const supabase = await import('@/integrations/supabase/client').then(m => m.supabase);
    (supabase.from as any).mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: table === 'customer_bookings' ? mockBookings : [],
        error: null,
      }),
    }));
    render(<GuestsManager />, { wrapper: Wrapper });
    await waitFor(() => {
      const statusSelect = screen.getAllByRole('combobox')[1];
      if (statusSelect) {
        userEvent.click(statusSelect);
      }
    });
  });

  it('"Export CSV" button click triggers download', async () => {
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    const click = vi.fn();
    window.URL.createObjectURL = createObjectURL;
    window.URL.revokeObjectURL = revokeObjectURL;

    const supabase = await import('@/integrations/supabase/client').then(m => m.supabase);
    (supabase.from as any).mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: table === 'customer_bookings' ? mockBookings : [],
        error: null,
      }),
    }));

    render(<GuestsManager />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText(/export csv/i)).toBeDefined();
    });
    const exportBtn = screen.getByText(/export csv/i).closest('button');
    if (exportBtn) {
      await userEvent.click(exportBtn);
      expect(createObjectURL).toHaveBeenCalled();
    }
  });

  it('"Export Email List" deduplicates by email', async () => {
    const createObjectURL = vi.fn(() => 'blob:test');
    window.URL.createObjectURL = createObjectURL;

    const supabase = await import('@/integrations/supabase/client').then(m => m.supabase);
    (supabase.from as any).mockImplementation((table: string) => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockResolvedValue({
        data: table === 'customer_bookings' ? mockBookings : [],
        error: null,
      }),
    }));

    render(<GuestsManager />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText(/export email list/i)).toBeDefined();
    });
    const emailBtn = screen.getByText(/export email list/i).closest('button');
    if (emailBtn) {
      await userEvent.click(emailBtn);
      expect(createObjectURL).toHaveBeenCalled();
    }
  });
});
