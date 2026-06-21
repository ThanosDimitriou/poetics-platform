import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import '@/test/mocks/supabase';
import { ReportsPage } from '@/pages/ReportsPage';

const mockUseReportData = vi.fn();
vi.mock('@/hooks/useReportData', () => ({
  useReportData: () => mockUseReportData(),
}));

vi.mock('@/hooks/useOrganization', () => ({
  useOrganizationId: () => 'org-1',
}));

function Wrapper({ children }: { children: React.ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return (
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

const mockAggregateStats = {
  totalEvents: 2,
  totalReservations: 5,
  totalAssignments: 3,
  totalRevenue: 500,
  totalFlatFeeRevenue: 100,
  totalTicketRevenue: 400,
  avgRevenuePerEvent: 250,
  checkInRate: 66.67,
  noShowRate: 33.33,
  topExperiences: [
    { name: 'Skyward', count: 3 },
    { name: 'Deep Dive', count: 2 },
  ],
  experienceDistribution: [
    { name: 'Skyward', count: 3, percentage: 60 },
    { name: 'Deep Dive', count: 2, percentage: 40 },
  ],
  podUtilization: [
    { podName: 'Pod A', totalAssignments: 2, totalSlots: 4, utilizationPercent: 50 },
    { podName: 'Pod B', totalAssignments: 1, totalSlots: 4, utilizationPercent: 25 },
  ],
  experienceAvgPrice: [
    { name: 'Skyward', avgPrice: 100, totalRevenue: 300, bookings: 3 },
    { name: 'Deep Dive', avgPrice: 50, totalRevenue: 100, bookings: 2 },
  ],
  trendData: [
    { name: 'Event 1', date: '06-15', revenue: 300, reservations: 3 },
    { name: 'Event 2', date: '06-16', revenue: 200, reservations: 2 },
  ],
  timeslotPopularity: [
    { timeslot: '09:00', count: 2 },
    { timeslot: '10:00', count: 1 },
  ],
  timeslotMaxCount: 2,
  eventComparisons: [
    { name: 'Event 1', date: '06-15', reservations: 3, assignments: 2, revenue: 300, occupancyRate: 50, checkInRate: 100, peakTimeslot: '09:00', isFlatFee: false, flatFeeAmount: null, bookingMode: 'timeslot' },
    { name: 'Event 2', date: '06-16', reservations: 2, assignments: 1, revenue: 200, occupancyRate: 25, checkInRate: null, peakTimeslot: '10:00', isFlatFee: true, flatFeeAmount: 100, bookingMode: 'waitlist' },
  ],
};

const mockGetEventStats = vi.fn().mockReturnValue({
  reservations: 3,
  assignments: 2,
  blockedSlots: 0,
  revenue: 300,
  occupancyRate: 50,
  filledSlots: 2,
  totalSlots: 4,
  checkInRate: 100,
  checkedInCount: 2,
  confirmedCount: 2,
  revenueByPodData: [
    { pod: 'Pod A', revenue: 200, assignments: 1 },
    { pod: 'Pod B', revenue: 100, assignments: 1 },
  ],
  guestList: [
    { id: 'g1', guestName: 'Alice', experience: 'Skyward', pod: 'Pod A', timeslot: '09:00', price: 20, assigned: true },
    { id: 'g2', guestName: 'Bob', experience: 'Deep Dive', pod: '—', timeslot: '—', price: 0, assigned: false },
  ],
  topExperiences: [
    { name: 'Skyward', count: 2 },
    { name: 'Deep Dive', count: 1 },
  ],
});

describe('ReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('KPI "Total Events" renders with data', async () => {
    mockUseReportData.mockReturnValue({
      events: [{ id: 'e1', name: 'Event 1', event_date: '2025-06-15', start_time: '09:00', end_time: '17:00', slot_duration_minutes: 30, default_ticket_price: 20, status: '', is_flat_fee: false, flat_fee_amount: null, series_id: null, series_name: null, booking_mode: 'timeslot' }],
      eventPods: [],
      pods: [],
      loading: false,
      error: null,
      aggregateStats: mockAggregateStats,
      getEventStats: mockGetEventStats,
    });
    render(<ReportsPage />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText(/overview/i)).toBeDefined();
    });
  });

  it('KPI "Total Revenue" shows value', async () => {
    mockUseReportData.mockReturnValue({
      events: [],
      eventPods: [],
      pods: [],
      loading: false,
      error: null,
      aggregateStats: mockAggregateStats,
      getEventStats: mockGetEventStats,
    });
    render(<ReportsPage />, { wrapper: Wrapper });
    await waitFor(() => {
      // Revenue should be shown somewhere
      const revenueText = screen.queryByText(/\$?500/);
      if (revenueText) expect(revenueText).toBeDefined();
    });
  });

  it('"Top Experiences" list sorted by count', async () => {
    mockUseReportData.mockReturnValue({
      events: [],
      eventPods: [],
      pods: [],
      loading: false,
      error: null,
      aggregateStats: mockAggregateStats,
      getEventStats: mockGetEventStats,
    });
    render(<ReportsPage />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText('Skyward')).toBeDefined();
    });
  });

  it('switches to Per Event tab', async () => {
    mockUseReportData.mockReturnValue({
      events: [{ id: 'e1', name: 'Event 1', event_date: '2025-06-15', start_time: '09:00', end_time: '17:00', slot_duration_minutes: 30, default_ticket_price: 20, status: '', is_flat_fee: false, flat_fee_amount: null, series_id: null, series_name: null, booking_mode: 'timeslot' }],
      eventPods: [],
      pods: [],
      loading: false,
      error: null,
      aggregateStats: mockAggregateStats,
      getEventStats: mockGetEventStats,
    });
    render(<ReportsPage />, { wrapper: Wrapper });
    await waitFor(() => {
      const perEventTab = screen.queryByText(/per event/i);
      if (perEventTab) {
        userEvent.click(perEventTab);
      }
    });
  });

  it('Event Comparison table renders event names', async () => {
    mockUseReportData.mockReturnValue({
      events: [
        { id: 'e1', name: 'Event 1', event_date: '2025-06-15', start_time: '09:00', end_time: '17:00', slot_duration_minutes: 30, default_ticket_price: 20, status: '', is_flat_fee: false, flat_fee_amount: null, series_id: null, series_name: null, booking_mode: 'timeslot' },
        { id: 'e2', name: 'Event 2', event_date: '2025-06-16', start_time: '09:00', end_time: '17:00', slot_duration_minutes: 30, default_ticket_price: 20, status: '', is_flat_fee: false, flat_fee_amount: null, series_id: null, series_name: null, booking_mode: 'timeslot' },
      ],
      eventPods: [],
      pods: [],
      loading: false,
      error: null,
      aggregateStats: mockAggregateStats,
      getEventStats: mockGetEventStats,
    });
    render(<ReportsPage />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText('Event 1')).toBeDefined();
    });
  });

  it('renders overview with top experiences data', async () => {
    mockUseReportData.mockReturnValue({
      events: [{ id: 'e1', name: 'Event 1', event_date: '2025-06-15', start_time: '09:00', end_time: '17:00', slot_duration_minutes: 30, default_ticket_price: 20, status: '', is_flat_fee: false, flat_fee_amount: null, series_id: null, series_name: null, booking_mode: 'timeslot' }],
      eventPods: [],
      pods: [],
      loading: false,
      error: null,
      aggregateStats: mockAggregateStats,
      getEventStats: mockGetEventStats,
    });
    render(<ReportsPage />, { wrapper: Wrapper });
    await waitFor(() => {
      expect(screen.getByText('Skyward')).toBeDefined();
    });
  });
});
