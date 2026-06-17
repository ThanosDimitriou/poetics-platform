alter table public.timeslot_assignments
  alter column timeslot type text
  using timeslot::text;

alter table public.timeslot_blocked_slots
  alter column timeslot type text
  using timeslot::text;

alter table public.customer_bookings
  alter column timeslot type text
  using timeslot::text,
  alter column client_local_time type text
  using client_local_time::text;