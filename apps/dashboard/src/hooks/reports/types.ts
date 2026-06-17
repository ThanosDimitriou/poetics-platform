export interface ReportEvent {
  id: string;
  name: string;
  event_date: string;
  start_time: string;
  end_time: string;
  status: string;
  slot_duration_minutes: number;
  default_ticket_price: number | null;
  is_flat_fee: boolean;
  flat_fee_amount: number | null;
  series_id: string | null;
  series_name: string | null;
  booking_mode: string;
}

export interface ReportReservation {
  id: string;
  guest_name: string;
  film: string;
  event_id: string | null;
}

export interface ReportAssignment {
  id: string;
  reservation_id: string;
  pod_id: string;
  timeslot: string;
  ticket_price: number | null;
}

export interface ReportPod {
  id: string;
  name: string;
}

export interface ReportBlockedSlot {
  id: string;
  pod_id: string;
  timeslot: string;
  event_id: string | null;
}

export interface ReportEventPod {
  id: string;
  event_id: string;
  pod_id: string;
}

export interface ReportCustomerBooking {
  id: string;
  event_id: string;
  guest_name: string;
  guest_email: string;
  status: string;
  checked_in_at: string | null;
  timeslot: string;
}

export interface ExperienceDistribution {
  name: string;
  count: number;
  percentage: number;
}

export interface PodUtilization {
  podName: string;
  totalAssignments: number;
  totalSlots: number;
  utilizationPercent: number;
}

export interface ExperienceAvgPrice {
  name: string;
  avgPrice: number;
  totalRevenue: number;
  bookings: number;
}

export interface TrendPoint {
  name: string;
  date: string;
  revenue: number;
  reservations: number;
}

export interface TimeslotPopularity {
  timeslot: string;
  count: number;
}

export interface EventComparison {
  name: string;
  date: string;
  reservations: number;
  assignments: number;
  revenue: number;
  flatFeeAmount: number | null;
  isFlatFee: boolean;
  occupancyRate: number;
  checkInRate: number | null;
  peakTimeslot: string | null;
  bookingMode: string;
}

export interface AggregateStats {
  totalEvents: number;
  totalReservations: number;
  totalAssignments: number;
  totalRevenue: number;
  totalFlatFeeRevenue: number;
  totalTicketRevenue: number;
  avgRevenuePerEvent: number;
  checkInRate: number;
  noShowRate: number;
  topExperiences: { name: string; count: number }[];
  experienceDistribution: ExperienceDistribution[];
  podUtilization: PodUtilization[];
  experienceAvgPrice: ExperienceAvgPrice[];
  trendData: TrendPoint[];
  timeslotPopularity: TimeslotPopularity[];
  timeslotMaxCount: number;
  eventComparisons: EventComparison[];
}

export interface ReportData {
  events: ReportEvent[];
  reservations: ReportReservation[];
  assignments: ReportAssignment[];
  pods: ReportPod[];
  blockedSlots: ReportBlockedSlot[];
  eventPods: ReportEventPod[];
  customerBookings: ReportCustomerBooking[];
}
