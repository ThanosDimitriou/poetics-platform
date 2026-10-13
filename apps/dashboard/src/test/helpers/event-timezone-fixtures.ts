import type { TimeslotEvent } from '@/hooks/useEvents';

export function venueEvent(overrides: Partial<TimeslotEvent> = {}): TimeslotEvent {
  return {
    id: 'event-1', name: 'Venue Day', event_date: '2030-06-15',
    start_time: '18:00', end_time: '23:00', time_zone: null,
    slot_duration_minutes: 30, default_ticket_price: 0, is_active: true,
    status: 'upcoming', booking_mode: 'timeslot', is_flat_fee: false,
    flat_fee_amount: null, requires_prepayment: false, kiosk_mode: false,
    series_id: null, series_name: null, created_at: '', updated_at: '',
    ...overrides,
  };
}
