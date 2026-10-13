import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { HelmetProvider } from 'react-helmet-async';
import BookingPage from '@/pages/BookingPage';

vi.mock('qrcode', () => ({
  default: {
    toCanvas: vi.fn((_canvas: HTMLCanvasElement, _text: string, _opts: Record<string, unknown>) => {
      return Promise.resolve();
    }),
  },
  toCanvas: vi.fn((_canvas: HTMLCanvasElement, _text: string, _opts: Record<string, unknown>) => {
    return Promise.resolve();
  }),
}));

const mockSingleEventAvailability = {
  is_series: false,
  event: {
    name: 'Genesis VR Showcase',
    event_date: '2026-06-15',
    start_time: '18:00',
    end_time: '21:00',
    slot_duration_minutes: 30,
    booking_mode: 'timeslot',
    status: 'active',
    requires_prepayment: false,
    default_ticket_price: 0,
    time_zone: 'Europe/Athens',
    booking_configured: true,
  },
  experiences: [
    { id: 'exp-1', name: 'Cosmic Journey', duration_minutes: 15 },
    { id: 'exp-2', name: 'Ocean Depths', duration_minutes: 20 },
  ],
  availability: [
    { timeslot: '18:00-18:30', available: 3, total: 4 },
    { timeslot: '18:30-19:00', available: 1, total: 4 },
    { timeslot: '19:00-19:30', available: 0, total: 4 }, // sold out
  ],
};

const mockSingleExperienceAvailability = {
  ...mockSingleEventAvailability,
  experiences: [
    { id: 'exp-single', name: 'Sole Experience', duration_minutes: 25 },
  ],
};

const mockSeriesAvailability = {
  is_series: true,
  series_name: 'Summer VR Festival',
  dates: [
    {
      event_id: 'ev-day-1',
      event: {
        name: 'Summer VR - Day 1',
        event_date: '2026-07-01',
        start_time: '14:00',
        end_time: '18:00',
        slot_duration_minutes: 30,
        booking_mode: 'timeslot',
        status: 'active',
        requires_prepayment: false,
        default_ticket_price: 0,
      },
      experiences: [{ id: 'exp-1', name: 'Cosmic Journey', duration_minutes: 15 }],
      availability: [{ timeslot: '14:00-14:30', available: 4, total: 4 }],
    },
    {
      event_id: 'ev-day-2',
      event: {
        name: 'Summer VR - Day 2',
        event_date: '2026-07-02',
        start_time: '14:00',
        end_time: '18:00',
        slot_duration_minutes: 30,
        booking_mode: 'timeslot',
        status: 'active',
        requires_prepayment: false,
        default_ticket_price: 0,
      },
      experiences: [{ id: 'exp-1', name: 'Cosmic Journey', duration_minutes: 15 }],
      availability: [{ timeslot: '14:00-14:30', available: 0, total: 4 }],
    },
  ],
};

function renderBookingPage(initialPath = '/book/test-token-123') {
  return render(
    <HelmetProvider>
      <MemoryRouter initialEntries={[initialPath]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <Routes>
          <Route path="/book/:token/:status?" element={<BookingPage />} />
        </Routes>
      </MemoryRouter>
    </HelmetProvider>
  );
}

describe('BookingPage flow & QR generation', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('renders error state when token availability fails', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('get-availability')) {
        return Promise.resolve({
          ok: false,
          status: 404,
          json: async () => ({ error: 'Invalid or expired booking link' }),
        });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });

    renderBookingPage();

    expect(await screen.findByText('Invalid or expired booking link')).toBeDefined();
    expect(screen.getByText('Booking Unavailable')).toBeDefined();
  });

  it('distinguishes missing venue configuration from sold-out availability', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => ({
      ...mockSingleEventAvailability,
      event: { ...mockSingleEventAvailability.event, time_zone: null, booking_configured: false },
      availability: [],
    }) });
    renderBookingPage();
    expect(await screen.findByText(/Booking setup is incomplete/)).toBeInTheDocument();
    expect(screen.queryByText(/No available times remaining/)).not.toBeInTheDocument();
  });

  it('labels times using the configured venue zone, not the browser zone', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: true, json: async () => mockSingleExperienceAvailability });
    renderBookingPage();
    expect(await screen.findByText('All times in Europe/Athens')).toBeInTheDocument();
  });

  it('progresses through complete booking flow: Experience -> Time -> Details -> QR Confirmation', async () => {
    const mockBookSlotResponse = {
      success: true,
      booking: {
        booking_id: 'bk-guest-uuid-999',
        booking_code: '581920',
        guest_name: 'Marcus Aurelius',
        timeslot: '18:00-18:30',
        experience: 'Cosmic Journey',
        event_date: '2026-06-15',
        event_name: 'Genesis VR Showcase',
      },
    };

    const mockFetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('get-availability')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => mockSingleEventAvailability,
        });
      }
      if (url.includes('book-slot')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => mockBookSlotResponse,
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => [],
      });
    });
    globalThis.fetch = mockFetch;

    const user = userEvent.setup();
    renderBookingPage();

    // 1. Initial page loaded with event name and experience choices
    expect(await screen.findByText('Genesis VR Showcase')).toBeDefined();
    expect(screen.getByText('Choose Your Experience')).toBeDefined();
    expect(screen.getByText('Cosmic Journey')).toBeDefined();
    expect(screen.getByText('Ocean Depths')).toBeDefined();

    // 2. Click Experience "Cosmic Journey"
    await user.click(screen.getByText('Cosmic Journey'));

    // 3. Step 2: Pick a Time
    expect(await screen.findByText('Pick a Time')).toBeDefined();
    // Slots rendered
    const availableSlot = screen.getByText('6:00 PM');
    expect(availableSlot).toBeDefined();

    // 4. Click slot 18:00
    await user.click(availableSlot);

    // 5. Step 3: Your Details
    expect(await screen.findByText('Your Details')).toBeDefined();

    // Try submitting without filling fields - triggers validation
    const confirmBtn = screen.getByRole('button', { name: /confirm booking/i });
    await user.click(confirmBtn);

    expect(await screen.findByText('Name is required')).toBeDefined();

    // Fill form
    await user.type(screen.getByLabelText(/name/i), 'Marcus Aurelius');
    await user.type(screen.getByLabelText(/email/i), 'marcus@stoic.org');

    // Consent terms checkbox
    const termsCheckbox = screen.getByRole('checkbox');
    await user.click(termsCheckbox);

    // Submit booking
    await user.click(confirmBtn);

    // 6. Verify fetch call to book-slot with Authorization header
    await waitFor(() => {
      const bookSlotCalls = mockFetch.mock.calls.filter(([u]) => u.includes('book-slot'));
      expect(bookSlotCalls.length).toBe(1);
      const [bookUrl, bookOpts] = bookSlotCalls[0];
      expect(bookUrl).toContain('/functions/v1/book-slot');
      expect(bookOpts.headers['Authorization']).toBeDefined();
      expect(bookOpts.headers['apikey']).toBeDefined();

      const parsedBody = JSON.parse(bookOpts.body);
      expect(parsedBody.guest_name).toBe('Marcus Aurelius');
      expect(parsedBody.guest_email).toBe('marcus@stoic.org');
      expect(parsedBody.timeslot).toBe('18:00-18:30');
      expect(parsedBody.experience_id).toBe('exp-1');
    });

    // 7. Verify Confirmation Screen with QR & Code
    expect(await screen.findByText("You're Booked!")).toBeDefined();
    expect(screen.getByText('581920')).toBeDefined(); // 6-digit booking code
    expect(screen.getByText('Show this QR code or 6-digit code at check-in')).toBeDefined();
    expect(screen.getByText('Marcus Aurelius')).toBeDefined();
    expect(screen.getByText('Cosmic Journey')).toBeDefined();
  });

  it('skips experience selection when event has only 1 experience', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('get-availability')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => mockSingleExperienceAvailability,
        });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });

    renderBookingPage();

    // Directly at "Pick a Time" without showing "Choose Your Experience"
    expect(await screen.findByText('Pick a Time')).toBeDefined();
    expect(screen.queryByText('Choose Your Experience')).toBeNull();
    expect(screen.getByText('Sole Experience')).toBeDefined();
  });

  it('supports multi-day series date selection step', async () => {
    globalThis.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes('get-availability')) {
        return Promise.resolve({
          ok: true,
          status: 200,
          json: async () => mockSeriesAvailability,
        });
      }
      return Promise.resolve({ ok: true, json: async () => [] });
    });

    const user = userEvent.setup();
    renderBookingPage();

    // Shows series title and Choose a Date step
    expect(await screen.findByText('Summer VR Festival')).toBeDefined();
    expect(screen.getByText('Choose a Date')).toBeDefined();

    // Day 1 has slots, Day 2 is full
    expect(screen.getByText(/Wednesday, July 1/i)).toBeDefined();
    expect(screen.getByText(/Thursday, July 2/i)).toBeDefined();
    expect(screen.getByText('Full')).toBeDefined();

    // Click Day 1
    await user.click(screen.getByText(/Wednesday, July 1/i));

    // Navigates directly to timeslots since Day 1 has only 1 experience
    expect(await screen.findByText('Pick a Time')).toBeDefined();
  });
});
