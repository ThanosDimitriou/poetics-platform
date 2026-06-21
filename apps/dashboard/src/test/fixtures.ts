import type { Database } from '@/integrations/supabase/types';
import type { ReportEvent, ReportPod, ReportReservation, ReportAssignment, ReportBlockedSlot, ReportEventPod, ReportCustomerBooking } from '@/hooks/reports/types';

type EventRow = Database['public']['Tables']['timeslot_events']['Row'];
type PodRow = Database['public']['Tables']['pods']['Row'];
type ReservationRow = Database['public']['Tables']['timeslot_reservations']['Row'];
type AssignmentRow = Database['public']['Tables']['timeslot_assignments']['Row'];
type CustomerBooking = Database['public']['Tables']['customer_bookings']['Row'];

export const mockPod = (overrides: Partial<PodRow> = {}): PodRow => ({
  id: 'pod-1',
  organization_id: 'org-1',
  name: 'Pod A',
  status: 'Active',
  kiosk_mode: false,
  selected_experience: null,
  staged_experience_id: null,
  launch_state: 'idle',
  launched_at: null,
  launched_by: null,
  duration_minutes: null,
  eta_end_at: null,
  x_position: 0,
  y_position: 0,
  sort_order: 0,
  notes: null,
  subtitle_enabled: false,
  subtitle_language: null,
  updated_by: null,
  updated_at: new Date().toISOString(),
  ...overrides,
}) as PodRow;

export const mockEvent = (overrides: Partial<EventRow> = {}): EventRow => ({
  id: 'event-1',
  organization_id: 'org-1',
  name: 'Test Event',
  event_date: new Date().toISOString().slice(0, 10),
  start_time: '09:00',
  end_time: '21:00',
  slot_duration_minutes: 30,
  default_ticket_price: 20,
  booking_mode: 'timeslot',
  is_flat_fee: false,
  flat_fee_amount: null,
  requires_prepayment: false,
  kiosk_mode: false,
  is_active: false,
  status: null,
  series_id: null,
  series_name: null,
  created_at: new Date().toISOString(),
  ...overrides,
}) as EventRow;

export const mockReservation = (overrides: Partial<ReservationRow> = {}): ReservationRow => ({
  id: 'res-1',
  event_id: 'event-1',
  organization_id: 'org-1',
  guest_name: 'Alice',
  film: 'Skyward',
  created_at: new Date().toISOString(),
  ...overrides,
}) as ReservationRow;

export const mockAssignment = (overrides: Partial<AssignmentRow> = {}): AssignmentRow => ({
  id: 'asn-1',
  reservation_id: 'res-1',
  pod_id: 'pod-1',
  timeslot: '09:00',
  ticket_price: null,
  organization_id: 'org-1',
  created_at: new Date().toISOString(),
  ...overrides,
}) as AssignmentRow;

export const mockBooking = (overrides: Partial<CustomerBooking> = {}): CustomerBooking => ({
  id: 'booking-1',
  event_id: 'event-1',
  organization_id: 'org-1',
  guest_name: 'Alice',
  email: 'alice@example.com',
  experience: 'Skyward',
  status: 'confirmed',
  checked_in_at: null,
  created_at: new Date().toISOString(),
  ...overrides,
}) as CustomerBooking;

// Report data helpers (for pure function tests)
export const mockReportEvent = (overrides: Partial<ReportEvent> = {}): ReportEvent => ({
  id: 'event-1',
  name: 'Test Event',
  event_date: '2025-06-15',
  start_time: '09:00',
  end_time: '10:30',
  status: '',
  slot_duration_minutes: 30,
  default_ticket_price: 20,
  is_flat_fee: false,
  flat_fee_amount: null,
  series_id: null,
  series_name: null,
  booking_mode: 'timeslot',
  ...overrides,
});

export const mockReportPod = (overrides: Partial<ReportPod> = {}): ReportPod => ({
  id: 'pod-1',
  name: 'Pod A',
  ...overrides,
});

export const mockReportReservation = (overrides: Partial<ReportReservation> = {}): ReportReservation => ({
  id: 'res-1',
  guest_name: 'Alice',
  film: 'Skyward',
  event_id: 'event-1',
  ...overrides,
});

export const mockReportAssignment = (overrides: Partial<ReportAssignment> = {}): ReportAssignment => ({
  id: 'asn-1',
  reservation_id: 'res-1',
  pod_id: 'pod-1',
  timeslot: '09:00',
  ticket_price: null,
  ...overrides,
});

export const mockReportBlockedSlot = (overrides: Partial<ReportBlockedSlot> = {}): ReportBlockedSlot => ({
  id: 'bs-1',
  pod_id: 'pod-1',
  timeslot: '10:00',
  event_id: 'event-1',
  ...overrides,
});

export const mockReportEventPod = (overrides: Partial<ReportEventPod> = {}): ReportEventPod => ({
  id: 'ep-1',
  event_id: 'event-1',
  pod_id: 'pod-1',
  ...overrides,
});

export const mockReportBooking = (overrides: Partial<ReportCustomerBooking> = {}): ReportCustomerBooking => ({
  id: 'booking-1',
  event_id: 'event-1',
  guest_name: 'Alice',
  guest_email: 'alice@example.com',
  status: 'confirmed',
  checked_in_at: null,
  timeslot: '09:00',
  ...overrides,
});
