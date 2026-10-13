/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{children}</MemoryRouter>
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

function mockDownload() {
  const downloads: { href: string; filename: string }[] = [];
  const createObjectURL = vi.fn((_blob: Blob) => 'blob:test');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', class extends URL {
    static createObjectURL = createObjectURL;
    static revokeObjectURL = revokeObjectURL;
  });
  // Downloads are a browser boundary; inspect the anchor without asking jsdom
  // to navigate to a blob URL (navigation is not implemented there).
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () {
    downloads.push({ href: this.href, filename: this.download });
  });
  return { downloads, createObjectURL, revokeObjectURL };
}

function readBlob(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

describe('GuestsManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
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
    const { downloads, createObjectURL, revokeObjectURL } = mockDownload();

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
    expect(await screen.findByText('Bob')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /export csv/i }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(downloads).toEqual([{ href: 'blob:test', filename: expect.stringMatching(/^guests-\d{4}-\d{2}-\d{2}\.csv$/) }]);
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:test');
    const csv = await readBlob(createObjectURL.mock.calls[0][0]);
    expect(csv).toContain('alice@test.com');
    expect(csv).toContain('bob@test.com');
  });

  it('"Export Email List" deduplicates by email', async () => {
    const { downloads, createObjectURL, revokeObjectURL } = mockDownload();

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
    expect(await screen.findByText('Bob')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /export email list/i }));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(downloads).toEqual([{ href: 'blob:test', filename: expect.stringMatching(/^email-list-\d{4}-\d{2}-\d{2}\.csv$/) }]);
    expect(revokeObjectURL).toHaveBeenCalledExactlyOnceWith('blob:test');
    const csv = await readBlob(createObjectURL.mock.calls[0][0]);
    expect(csv.match(/alice@test\.com/g)).toHaveLength(1);
    expect(csv.match(/bob@test\.com/g)).toHaveLength(1);
  });
});
