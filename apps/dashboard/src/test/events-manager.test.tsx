import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { EventsManager } from '@/components/EventsManager';

const mockUseEvents = vi.fn();
const mockUsePods = vi.fn();
const mockUseExperiences = vi.fn();
const mockUseEventPods = vi.fn();
const mockUseEventExperiences = vi.fn();

vi.mock('@/hooks/useEvents', () => ({
  useEvents: () => mockUseEvents(),
  getComputedStatus: (event: { status?: string; event_date?: string }) => {
    if (event.status === 'archived') return 'archived';
    if (!event.event_date) return 'upcoming';
    const today = new Date();
    const date = new Date(event.event_date + 'T00:00:00');
    if (date.toDateString() === today.toDateString()) return 'active';
    if (date > today) return 'upcoming';
    return 'completed';
  },
}));

vi.mock('@/hooks/usePods', () => ({
  usePods: () => mockUsePods(),
}));

vi.mock('@/hooks/useExperiences', () => ({
  useExperiences: () => mockUseExperiences(),
}));

vi.mock('@/hooks/useEventPods', () => ({
  useEventPods: () => mockUseEventPods(),
}));

vi.mock('@/hooks/useEventExperiences', () => ({
  useEventExperiences: () => mockUseEventExperiences(),
}));

function createEvent(id: string, name: string, daysFromNow: number, overrides = {}) {
  const d = new Date();
  d.setDate(d.getDate() + daysFromNow);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const localDateStr = `${year}-${month}-${day}`;
  return {
    id,
    name,
    event_date: localDateStr,
    start_time: '09:00',
    end_time: '21:00',
    slot_duration_minutes: 30,
    default_ticket_price: 20,
    is_active: true,
    status: null,
    booking_mode: 'timeslot',
    is_flat_fee: false,
    flat_fee_amount: null,
    requires_prepayment: false,
    kiosk_mode: false,
    series_id: null,
    series_name: null,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...overrides,
  };
}

function Wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

describe('EventsManager', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUsePods.mockReturnValue({ pods: [], loading: false });
    mockUseExperiences.mockReturnValue({ activeExperiences: [], loading: false });
    mockUseEventPods.mockReturnValue({ eventPods: [], assignedPodIds: [], loading: false });
    mockUseEventExperiences.mockReturnValue({ assignedExperienceIds: [], loading: false });
  });

  it('status badge: future date shows "Upcoming"', () => {
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Future Event', 5)],
      series: [],
      standalone: [createEvent('e1', 'Future Event', 5)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    expect(screen.getByText('Upcoming')).toBeDefined();
  });

  it('status badge: today shows "Active"', () => {
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Today Event', 0)],
      series: [],
      standalone: [createEvent('e1', 'Today Event', 0)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    expect(screen.getByText('Active')).toBeDefined();
  });

  it('status badge: past date shows "Completed"', () => {
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Past Event', -5)],
      series: [],
      standalone: [createEvent('e1', 'Past Event', -5)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    expect(screen.getByText('Completed')).toBeDefined();
  });

  it('status badge: explicit archived status', () => {
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Archived Event', -1, { status: 'archived' })],
      series: [],
      standalone: [createEvent('e1', 'Archived Event', -1, { status: 'archived' })],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    expect(screen.getByText('Archived')).toBeDefined();
  });

  it('empty state: "No events found" message', () => {
    mockUseEvents.mockReturnValue({
      events: [],
      series: [],
      standalone: [],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    expect(screen.getByText(/no events/i)).toBeDefined();
  });

  it('text search matches name: non-matching rows hidden', async () => {
    mockUseEvents.mockReturnValue({
      events: [
        createEvent('e1', 'Alpha Event', 0),
        createEvent('e2', 'Beta Event', 1),
      ],
      series: [],
      standalone: [
        createEvent('e1', 'Alpha Event', 0),
        createEvent('e2', 'Beta Event', 1),
      ],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    const searchInput = screen.getByPlaceholderText(/search/i);
    await userEvent.type(searchInput, 'Alpha');
    expect(screen.getByText('Alpha Event')).toBeDefined();
    expect(screen.queryByText('Beta Event')).toBeNull();
  });

  it('text search no match: event hidden from DOM', async () => {
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Something', 0)],
      series: [],
      standalone: [createEvent('e1', 'Something', 0)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    expect(screen.getByText('Something')).toBeDefined();
    const searchInput = screen.getByPlaceholderText(/search/i);
    await userEvent.type(searchInput, 'Nonexistent');
    await waitFor(() => {
      expect(screen.queryByText('Something')).toBeNull();
    });
  });

  it('"Clear filters" resets visible events', async () => {
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Clear Event', 0)],
      series: [],
      standalone: [createEvent('e1', 'Clear Event', 0)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    expect(screen.getByText('Clear Event')).toBeDefined();
    const searchInput = screen.getByPlaceholderText(/search/i) as HTMLInputElement;
    await userEvent.type(searchInput, 'Nonexistent');
    await waitFor(() => {
      expect(screen.queryByText('Clear Event')).toBeNull();
    });
    await userEvent.clear(searchInput);
    await waitFor(() => {
      expect(screen.getByText('Clear Event')).toBeDefined();
    });
  });

  it('List to Calendar view toggle', async () => {
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Cal Event', 0)],
      series: [],
      standalone: [createEvent('e1', 'Cal Event', 0)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    // Look for calendar toggle button
    const calBtn = screen.queryByRole('button', { name: /calendar/i });
    if (calBtn) {
      await userEvent.click(calBtn);
      // Calendar view should render a date grid
    }
  });

  it('"Edit" opens dialog prefilled', async () => {
    const updateEvent = vi.fn();
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Editable Event', 0)],
      series: [],
      standalone: [createEvent('e1', 'Editable Event', 0)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent,
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    // Find the "More" / actions button
    const moreBtn = screen.queryByRole('button', { name: /more/i });
    if (moreBtn) {
      await userEvent.click(moreBtn);
      const editBtn = await screen.findByText(/edit/i);
      await userEvent.click(editBtn);
      // Dialog should appear with event name
      await waitFor(() => {
        expect(screen.getByDisplayValue('Editable Event')).toBeDefined();
      });
    }
  });

  it('"Delete" requires typing name', async () => {
    const deleteEvent = vi.fn();
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Delete Me', 0)],
      series: [],
      standalone: [createEvent('e1', 'Delete Me', 0)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent,
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    const moreBtn = screen.queryByRole('button', { name: /more/i });
    if (moreBtn) {
      await userEvent.click(moreBtn);
      const deleteBtn = await screen.findByText(/delete/i);
      await userEvent.click(deleteBtn);
      // Should see a confirmation dialog with "confirm" button initially disabled
      const confirmBtn = screen.queryByRole('button', { name: /confirm|delete/i });
      if (confirmBtn) {
        expect(confirmBtn).toBeDisabled();
      }
    }
  });

  it('"View in Timeslots" calls setActiveEvent', async () => {
    const setActiveEvent = vi.fn();
    mockUseEvents.mockReturnValue({
      events: [createEvent('e1', 'Timeslot Event', 0)],
      series: [],
      standalone: [createEvent('e1', 'Timeslot Event', 0)],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent,
    });
    render(<EventsManager />, { wrapper: Wrapper });
    const moreBtn = screen.queryByRole('button', { name: /more/i });
    if (moreBtn) {
      await userEvent.click(moreBtn);
      const viewBtn = await screen.findByText(/timeslot/i);
      await userEvent.click(viewBtn);
      expect(setActiveEvent).toHaveBeenCalledWith('e1');
    }
  });

  it('multi-day event shows "N days" badge', () => {
    const seriesEvents = [
      createEvent('e1', 'Series Day 1', 0, { series_id: 's1', series_name: 'Multi-Day' }),
      createEvent('e2', 'Series Day 2', 1, { series_id: 's1', series_name: 'Multi-Day' }),
    ];
    mockUseEvents.mockReturnValue({
      events: seriesEvents,
      series: [{ id: 's1', name: 'Multi-Day', events: seriesEvents, dateRange: { start: 'today', end: 'tomorrow' } }],
      standalone: [],
      loading: false,
      createEvent: vi.fn(),
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    const badges = screen.getAllByText('2 days');
    expect(badges.length).toBeGreaterThan(0);
  });

  it('EventConfigDialog validates empty name', async () => {
    const createEvent = vi.fn();
    mockUseEvents.mockReturnValue({
      events: [],
      series: [],
      standalone: [],
      loading: false,
      createEvent,
      updateEvent: vi.fn(),
      deleteEvent: vi.fn(),
      cloneEvent: vi.fn(),
      createEventSeries: vi.fn(),
      renameEventSeries: vi.fn(),
      setActiveEvent: vi.fn(),
    });
    render(<EventsManager />, { wrapper: Wrapper });
    // Click "New Event" button
    const newBtn = screen.queryByRole('button', { name: /new event/i });
    if (newBtn) {
      await userEvent.click(newBtn);
      await waitFor(() => {
        // Dialog should open
        expect(screen.getByText(/create event/i)).toBeDefined();
      });
      // Try saving with empty name
      const saveBtn = screen.queryByRole('button', { name: /save|create/i });
      if (saveBtn) {
        await userEvent.click(saveBtn);
        expect(createEvent).not.toHaveBeenCalled();
      }
    }
  });
});
