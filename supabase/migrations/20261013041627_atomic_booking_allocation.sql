-- Booking writes are one transaction. RPCs are invoker functions callable only
-- by service_role; the public Edge endpoints must prove token/payment authority.
-- Historical duplicate assignments are not deleted or silently rewritten.
-- Existing schedules contain local wall times, with no trustworthy venue zone.
-- Leave them NULL: an operator must explicitly configure/backfill each event.
alter table public.timeslot_events add column time_zone text;
alter table public.customer_bookings add column slot_starts_at timestamptz;
comment on column public.timeslot_events.time_zone is
  'Explicit IANA venue time zone (or UTC). NULL disables new public bookings; no inferred/default zone.';
comment on column public.customer_bookings.slot_starts_at is
  'Authoritative instant captured when capacity is allocated; NULL on historical rows without verified venue time zone.';

create or replace function public.validate_event_time_zone()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  -- Schedule edits use the same event lock as allocation. Allocation performs
  -- ordinary MVCC reads (not row-locking reads), avoiding inverted lock order.
  if new.organization_id is not null then
    perform pg_advisory_xact_lock(hashtextextended('booking:' || new.organization_id || ':' || new.id, 0));
  end if;
  if new.time_zone is not null and (
    (new.time_zone <> 'UTC' and strpos(new.time_zone, '/') = 0)
    or new.time_zone like 'posix/%' or new.time_zone like 'right/%'
    or not exists (select 1 from pg_catalog.pg_timezone_names where name = new.time_zone)
  ) then raise exception 'Invalid event time zone: use an IANA venue name or UTC' using errcode = '23514'; end if;
  return new;
end;
$$;
revoke all on function public.validate_event_time_zone() from public, anon, authenticated;
create trigger validate_event_time_zone before insert or update of time_zone, event_date, start_time, end_time, slot_duration_minutes, booking_mode, requires_prepayment, default_ticket_price
  on public.timeslot_events for each row execute function public.validate_event_time_zone();

-- Local labels cannot distinguish the two occurrences of a fall-back hour.
-- Reject gaps/overlaps instead of allowing PostgreSQL's implicit offset choice.
create or replace function public.booking_slot_instant(p_local timestamp, p_zone text)
returns timestamptz language plpgsql stable security invoker set search_path = public, pg_temp as $$
declare seed timestamptz; result timestamptz; candidates integer;
begin
  if p_zone is null then raise exception 'Event time zone must be configured' using errcode = '23514'; end if;
  seed := p_local at time zone p_zone;
  with offsets as (
    select distinct (probe at time zone p_zone) - (probe at time zone 'UTC') as utc_offset
    from generate_series(seed - interval '2 days', seed + interval '2 days', interval '12 hours') as probe
  ), instants as (
    select distinct (p_local - utc_offset) at time zone 'UTC' as instant from offsets
  )
  select count(*)::integer, min(instant) into candidates, result from instants
    where instant at time zone p_zone = p_local;
  if candidates <> 1 then raise exception 'Nonexistent or ambiguous local slot time; revise event schedule' using errcode = '23514'; end if;
  return result;
end;
$$;
revoke all on function public.booking_slot_instant(timestamp,text) from public, anon, authenticated;
grant execute on function public.booking_slot_instant(timestamp,text) to service_role;

-- Read-side counterpart for get-availability: return authoritative instants and
-- eligibility, so a browser's wall clock never determines advertised capacity.
create or replace function public.booking_event_slot_times(p_event_id uuid, p_organization_id uuid)
returns table(timeslot text, slot_starts_at timestamptz, bookable boolean)
language plpgsql security invoker set search_path = public, pg_temp as $$
declare ev public.timeslot_events%rowtype; first_min integer; last_min integer; minute integer;
  end_at timestamptz; event_ended boolean := false; eligible_after timestamptz;
begin
  if current_user <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  select * into ev from public.timeslot_events where id = p_event_id and organization_id = p_organization_id;
  if not found then raise exception 'Invalid event selection' using errcode = '42501'; end if;
  if ev.slot_duration_minutes <= 0 or ev.slot_duration_minutes > 1440 then raise exception 'Invalid slot duration' using errcode = '22023'; end if;
  first_min := extract(hour from ev.start_time)::integer * 60 + extract(minute from ev.start_time)::integer;
  last_min := extract(hour from ev.end_time)::integer * 60 + extract(minute from ev.end_time)::integer;
  if last_min <= first_min then last_min := last_min + 1440; end if;
  eligible_after := clock_timestamp() + case when ev.requires_prepayment then interval '35 minutes' else interval '0' end;
  begin
    event_ended := public.booking_slot_instant(ev.event_date + make_interval(mins => last_min),ev.time_zone) <= clock_timestamp();
  exception when check_violation then event_ended := true;
  end;
  minute := first_min;
  while minute + ev.slot_duration_minutes <= last_min loop
    timeslot := lpad((minute % 1440 / 60)::text,2,'0') || ':' || lpad((minute % 60)::text,2,'0') || '-'
      || lpad(((minute + ev.slot_duration_minutes) % 1440 / 60)::text,2,'0') || ':' || lpad(((minute + ev.slot_duration_minutes) % 60)::text,2,'0');
    slot_starts_at := null;
    bookable := false;
    if not event_ended then
      begin
        slot_starts_at := public.booking_slot_instant(ev.event_date + make_interval(mins => minute),ev.time_zone);
        end_at := public.booking_slot_instant(ev.event_date + make_interval(mins => minute + ev.slot_duration_minutes),ev.time_zone);
        bookable := slot_starts_at > eligible_after and end_at > slot_starts_at;
      exception when check_violation then slot_starts_at := null; bookable := false;
      end;
    end if;
    return next;
    minute := minute + ev.slot_duration_minutes;
  end loop;
end;
$$;
revoke all on function public.booking_event_slot_times(uuid,uuid) from public, anon, authenticated;
grant execute on function public.booking_event_slot_times(uuid,uuid) to service_role;

create table public.booking_payment_intents (
  booking_id uuid primary key references public.customer_bookings(id) on delete cascade,
  organization_id uuid not null references public.organizations(id),
  event_id uuid not null references public.timeslot_events(id),
  amount_cents bigint not null check (amount_cents > 0),
  currency text not null default 'eur' check (currency = 'eur'),
  checkout_snapshot jsonb not null,
  stripe_session_id text unique,
  state text not null default 'pending' check (state in ('pending', 'paid', 'expired')),
  expires_at timestamptz not null default (now() + interval '40 minutes'),
  paid_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.booking_payment_intents enable row level security;
revoke all on public.booking_payment_intents from public, anon, authenticated;
grant all on public.booking_payment_intents to service_role;

create table public.booking_request_keys (
  organization_id uuid not null references public.organizations(id),
  request_key text not null,
  request_fingerprint text not null,
  booking_id uuid not null references public.customer_bookings(id) on delete cascade,
  primary key (organization_id, request_key)
);
alter table public.booking_request_keys enable row level security;
revoke all on public.booking_request_keys from public, anon, authenticated;
grant all on public.booking_request_keys to service_role;

-- All writers (including dashboard assignment/block writes) share the same
-- event lock. Locking only inside the RPC would leave direct writes racing it.
create or replace function public.guard_booking_capacity()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  event_org uuid;
begin
  select organization_id into event_org from public.timeslot_events where id = new.event_id;
  if event_org is null or new.organization_id is distinct from event_org
    or not exists (select 1 from public.pods where id = new.pod_id and organization_id = event_org) then
    raise exception 'Invalid tenant relationship' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('booking:' || event_org || ':' || new.event_id, 0));
  if tg_table_name = 'timeslot_assignments' then
    if not exists (select 1 from public.timeslot_reservations
      where id = new.reservation_id and organization_id = event_org and event_id = new.event_id) then
      raise exception 'Invalid reservation relationship' using errcode = '23514';
    end if;
    if exists (select 1 from public.timeslot_assignments where event_id = new.event_id
      and pod_id = new.pod_id and timeslot = new.timeslot and id <> new.id)
      or exists (select 1 from public.timeslot_blocked_slots where event_id = new.event_id
      and pod_id = new.pod_id and timeslot = new.timeslot) then
      raise exception 'Slot is occupied' using errcode = '23505';
    end if;
  else
    if exists (select 1 from public.timeslot_assignments where event_id = new.event_id
      and pod_id = new.pod_id and timeslot = new.timeslot) then
      raise exception 'Slot is occupied' using errcode = '23505';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_booking_capacity() from public, anon, authenticated;
create trigger guard_assignment_capacity before insert or update of event_id, organization_id, pod_id, timeslot, reservation_id
  on public.timeslot_assignments for each row execute function public.guard_booking_capacity();
create trigger guard_block_capacity before insert or update of event_id, organization_id, pod_id, timeslot
  on public.timeslot_blocked_slots for each row execute function public.guard_booking_capacity();

create or replace function public.booking_result(p_booking_id uuid)
returns jsonb language sql stable security invoker set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'booking_id', b.id, 'booking_code', b.booking_code, 'guest_name', b.guest_name, 'guest_email', b.guest_email,
    'timeslot', b.timeslot, 'status', b.status, 'experience', x.name,
    'event_name', e.name, 'event_date', e.event_date, 'event_time_zone', e.time_zone, 'slot_starts_at', b.slot_starts_at,
    'organization_id', b.organization_id, 'event_id', b.event_id
  ) from public.customer_bookings b
  join public.timeslot_events e on e.id = b.event_id and e.organization_id = b.organization_id
  join public.experiences x on x.id = b.experience_id and x.organization_id = b.organization_id
  where b.id = p_booking_id;
$$;
revoke all on function public.booking_result(uuid) from public, anon, authenticated;
grant execute on function public.booking_result(uuid) to service_role;

-- Guest UI/email/offline check-in contract: exactly six ASCII digits, including
-- leading zeros. UUIDv4's first 20 bits are cryptographically random and contain
-- no fixed version/variant bits. Rejection sampling avoids modulo bias over the
-- 1,000,000-code namespace. NULL consumes one attempt in the bounded allocator.
create or replace function public.draw_booking_code()
returns text language plpgsql volatile security invoker set search_path = pg_catalog, pg_temp as $$
declare draw integer;
begin
  draw := ('x' || substr(pg_catalog.gen_random_uuid()::text, 1, 5))::bit(20)::integer;
  if draw >= 1000000 then return null; end if;
  return lpad(draw::text, 6, '0');
end;
$$;
revoke all on function public.draw_booking_code() from public, anon, authenticated;
grant execute on function public.draw_booking_code() to service_role;

create or replace function public.allocate_customer_booking(p_request jsonb)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare
  token_row public.booking_tokens%rowtype;
  token_event public.timeslot_events%rowtype;
  ev public.timeslot_events%rowtype;
  exp public.experiences%rowtype;
  booking public.customer_bookings%rowtype;
  existing_key public.booking_request_keys%rowtype;
  payment public.booking_payment_intents%rowtype;
  expired record;
  requested_event uuid;
  requested_experience uuid;
  guest text := trim(p_request->>'guest_name');
  email text := lower(trim(p_request->>'guest_email'));
  mode text := coalesce(p_request->>'mode', 'free');
  v_request_key text;
  fingerprint text;
  slot text;
  requested_slot text := p_request->>'timeslot';
  selected_pod uuid;
  reservation uuid;
  start_min integer;
  end_min integer;
  minute integer;
  walk_in boolean;
  slot_start timestamptz;
  slot_end timestamptz;
  earliest_start timestamptz;
  candidate_code text;
  code_attempt integer;
begin
  if current_user <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if mode not in ('free', 'payment') or guest is null or length(guest) not between 1 and 100
    or email is null or length(email) > 255 or email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or length(coalesce(p_request->>'token','')) not between 1 and 100 then
    raise exception 'Invalid booking request' using errcode = '22023';
  end if;
  requested_experience := (p_request->>'experience_id')::uuid;
  select * into token_row from public.booking_tokens where token = p_request->>'token' and is_active;
  if not found or token_row.organization_id is null then raise exception 'Invalid booking link' using errcode = '42501'; end if;
  select * into token_event from public.timeslot_events where id = token_row.event_id
    and organization_id = token_row.organization_id;
  if not found then raise exception 'Invalid booking link' using errcode = '42501'; end if;
  requested_event := coalesce((p_request->>'event_id')::uuid, token_event.id);
  select * into ev from public.timeslot_events where id = requested_event and organization_id = token_event.organization_id;
  if not found or (ev.id <> token_event.id and (ev.series_id is null or ev.series_id is distinct from token_event.series_id)) then
    raise exception 'Invalid event selection' using errcode = '42501';
  end if;
  select * into exp from public.experiences where id = requested_experience and organization_id = ev.organization_id and status = 'active';
  if not found or not exists (select 1 from public.event_experiences where event_id = ev.id
    and experience_id = exp.id and organization_id = ev.organization_id) then
    raise exception 'Invalid experience selection' using errcode = '42501';
  end if;
  if mode = 'free' and ev.requires_prepayment then raise exception 'Payment required' using errcode = '42501'; end if;
  if mode = 'payment' and (not ev.requires_prepayment or coalesce(ev.default_ticket_price, 0) <= 0) then
    raise exception 'Invalid payment configuration' using errcode = '22023';
  end if;
  if ev.slot_duration_minutes <= 0 or ev.slot_duration_minutes > 1440 then
    raise exception 'Invalid slot duration' using errcode = '22023';
  end if;
  walk_in := ev.booking_mode = 'waitlist';
  -- A public caller cannot switch an ordinary event to auto-check-in mode.
  if coalesce((p_request->>'waitlist')::boolean, false) and not walk_in then
    raise exception 'Invalid booking mode' using errcode = '22023';
  end if;
  fingerprint := encode(sha256(convert_to(jsonb_build_array(ev.id, exp.id, guest, email, requested_slot, walk_in, mode)::text, 'UTF8')), 'hex');
  v_request_key := coalesce(nullif(p_request->>'idempotency_key',''), 'legacy:' || fingerprint);
  if length(v_request_key) > 200 then raise exception 'Invalid idempotency key' using errcode = '22023'; end if;
  -- Lock order is request key, then event, then booking/payment rows.
  perform pg_advisory_xact_lock(hashtextextended('request:' || ev.organization_id || ':' || v_request_key, 0));
  perform pg_advisory_xact_lock(hashtextextended('booking:' || ev.organization_id || ':' || ev.id, 0));
  select * into existing_key from public.booking_request_keys where organization_id = ev.organization_id and request_key = v_request_key;
  if found then
    if existing_key.request_fingerprint <> fingerprint then raise exception 'Idempotency key reused with different request' using errcode = '23505'; end if;
    select * into booking from public.customer_bookings where id = existing_key.booking_id;
    select * into payment from public.booking_payment_intents where booking_id = booking.id;
    if booking.status not in ('confirmed', 'checked_in', 'payment_pending') or (booking.status = 'payment_pending' and
      (payment.expires_at <= clock_timestamp() or booking.slot_starts_at is null or booking.slot_starts_at <= clock_timestamp())) then
      raise exception 'Booking attempt expired; use a new idempotency key' using errcode = '23514';
    end if;
    return jsonb_build_object('booking', public.booking_result(booking.id), 'payment', to_jsonb(payment), 'replayed', true);
  end if;
  -- Context was read before waiting for the advisory lock. Fail closed if a
  -- concurrent operator changed scheduling/payment policy while we waited.
  if not exists (select 1 from public.timeslot_events e where e.id = ev.id and e.organization_id = ev.organization_id
    and e.event_date = ev.event_date and e.start_time = ev.start_time and e.end_time = ev.end_time
    and e.time_zone is not distinct from ev.time_zone and e.slot_duration_minutes = ev.slot_duration_minutes
    and e.booking_mode = ev.booking_mode and e.requires_prepayment = ev.requires_prepayment
    and e.default_ticket_price is not distinct from ev.default_ticket_price) then
    raise exception 'Event configuration changed; please retry' using errcode = '23514';
  end if;
  -- Release abandoned checkout holds in this event, in this same transaction.
  for expired in select b.id, b.reservation_id from public.customer_bookings b
    join public.booking_payment_intents p on p.booking_id = b.id
    where b.organization_id = ev.organization_id and b.event_id = ev.id
      and b.status = 'payment_pending' and p.state = 'pending' and p.expires_at <= now()
    for update of b, p
  loop
    update public.customer_bookings set status = 'expired', reservation_id = null, pod_id = null where id = expired.id;
    update public.booking_payment_intents set state = 'expired' where booking_id = expired.id;
    delete from public.timeslot_reservations where id = expired.reservation_id;
  end loop;
  start_min := extract(hour from ev.start_time)::integer * 60 + extract(minute from ev.start_time)::integer;
  end_min := extract(hour from ev.end_time)::integer * 60 + extract(minute from ev.end_time)::integer;
  if end_min <= start_min then end_min := end_min + 1440; end if;
  if ev.time_zone is null then raise exception 'Event time zone must be configured' using errcode = '23514'; end if;
  if public.booking_slot_instant(ev.event_date + make_interval(mins => end_min), ev.time_zone) <= clock_timestamp() then
    raise exception 'Event has ended' using errcode = '23514';
  end if;
  -- Read the actual DB clock after lock acquisition. Transaction-start now()
  -- and arbitrary client-local clocks must not authorize expired capacity.
  -- Stripe needs a >=30-minute session; our stable session expires in 35 min.
  earliest_start := clock_timestamp() + case when mode = 'payment' then interval '35 minutes' else interval '0' end;
  minute := start_min;
  while minute + ev.slot_duration_minutes <= end_min loop
    slot := lpad((minute % 1440 / 60)::text,2,'0') || ':' || lpad((minute % 60)::text,2,'0') || '-'
      || lpad(((minute + ev.slot_duration_minutes) % 1440 / 60)::text,2,'0') || ':' || lpad(((minute + ev.slot_duration_minutes) % 60)::text,2,'0');
    if walk_in or slot = requested_slot then
      slot_start := public.booking_slot_instant(ev.event_date + make_interval(mins => minute), ev.time_zone);
      slot_end := public.booking_slot_instant(ev.event_date + make_interval(mins => minute + ev.slot_duration_minutes), ev.time_zone);
      if slot_end <= slot_start or slot_start <= earliest_start then
        minute := minute + ev.slot_duration_minutes;
        continue;
      end if;
      select p.id into selected_pod from public.pods p where p.organization_id = ev.organization_id
        and (not exists (select 1 from public.event_pods where event_id = ev.id)
          or exists (select 1 from public.event_pods ep where ep.event_id = ev.id and ep.organization_id = ev.organization_id and ep.pod_id = p.id))
        and not exists (select 1 from public.timeslot_assignments a where a.event_id = ev.id and a.pod_id = p.id and a.timeslot = slot)
        and not exists (select 1 from public.timeslot_blocked_slots s where s.event_id = ev.id and s.pod_id = p.id and s.timeslot = slot)
        order by p.sort_order, p.id limit 1;
      exit when selected_pod is not null;
    end if;
    minute := minute + ev.slot_duration_minutes;
  end loop;
  if selected_pod is null then raise exception 'No available future slot' using errcode = '23505'; end if;
  if slot_start <= clock_timestamp() then raise exception 'Slot has already started' using errcode = '23514'; end if;
  insert into public.timeslot_reservations(organization_id,event_id,guest_name,film)
    values(ev.organization_id,ev.id,guest,exp.name) returning id into reservation;
  insert into public.timeslot_assignments(organization_id,event_id,reservation_id,pod_id,timeslot)
    values(ev.organization_id,ev.id,reservation,selected_pod,slot);
  for code_attempt in 1..64 loop
    candidate_code := public.draw_booking_code();
    if candidate_code is null then continue; end if;
    insert into public.customer_bookings(organization_id,event_id,experience_id,reservation_id,pod_id,booking_code,guest_name,guest_email,timeslot,status,checked_in_at,client_local_date,client_local_time,slot_starts_at)
      values(ev.organization_id,ev.id,exp.id,reservation,selected_pod,candidate_code,guest,email,slot,
        case when mode = 'payment' then 'payment_pending' when walk_in then 'checked_in' else 'confirmed' end,
        case when mode = 'free' and walk_in then now() else null end,
        (p_request->>'client_local_date')::date,(p_request->>'client_local_time')::time,slot_start)
      -- The existing global unique index arbitrates even across different event
      -- locks and includes legacy/cancelled/expired rows. Other unique violations
      -- still propagate; do not swallow unrelated integrity failures.
      on conflict (booking_code) do nothing
      returning * into booking;
    exit when found;
  end loop;
  if booking.id is null then
    -- An exception rolls back the reservation/assignment and every other write.
    -- 54000 maps to a retriable 503; no unbounded scan/loop near namespace exhaustion.
    raise exception 'Unable to allocate a unique six-digit booking code after 64 draws; retry or expand the code space'
      using errcode = '54000';
  end if;
  insert into public.booking_request_keys values(ev.organization_id,v_request_key,fingerprint,booking.id);
  if mode = 'payment' then
    insert into public.booking_payment_intents(booking_id,organization_id,event_id,amount_cents,checkout_snapshot)
      values(booking.id,ev.organization_id,ev.id,round(ev.default_ticket_price * 100)::bigint,
        jsonb_build_object('guest_email',email,'event_name',ev.name,'experience',exp.name,'timeslot',slot,
          'token',p_request->>'token','app_url',p_request->>'checkout_origin')) returning * into payment;
  end if;
  return jsonb_build_object('booking',public.booking_result(booking.id),'payment',to_jsonb(payment),'replayed',false);
end;
$$;
revoke all on function public.allocate_customer_booking(jsonb) from public, anon, authenticated;
grant execute on function public.allocate_customer_booking(jsonb) to service_role;

create or replace function public.bind_booking_checkout(p_booking_id uuid, p_session_id text)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare p public.booking_payment_intents%rowtype;
begin
  if current_user <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  if p_session_id is null or p_session_id !~ '^cs_' then raise exception 'Invalid checkout session' using errcode = '22023'; end if;
  select * into p from public.booking_payment_intents where booking_id = p_booking_id for update;
  if not found or p.state <> 'pending' or p.expires_at <= clock_timestamp()
    or not exists (select 1 from public.customer_bookings where id = p_booking_id and slot_starts_at > clock_timestamp()) then
    raise exception 'Payment attempt expired' using errcode = '23514';
  end if;
  if p.stripe_session_id is not null and p.stripe_session_id <> p_session_id then raise exception 'Checkout already bound' using errcode = '23505'; end if;
  update public.booking_payment_intents set stripe_session_id = p_session_id where booking_id = p_booking_id;
end;
$$;
revoke all on function public.bind_booking_checkout(uuid,text) from public, anon, authenticated;
grant execute on function public.bind_booking_checkout(uuid,text) to service_role;

create or replace function public.finalize_booking_payment(p_booking_id uuid, p_session_id text, p_amount_cents bigint, p_currency text)
returns jsonb language plpgsql security invoker set search_path = public, pg_temp as $$
declare p public.booking_payment_intents%rowtype; b public.customer_bookings%rowtype;
begin
  if current_user <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  select * into p from public.booking_payment_intents where booking_id = p_booking_id;
  if not found then raise exception 'Unknown payment intent' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p.organization_id || ':' || p.event_id, 0));
  select * into b from public.customer_bookings where id = p_booking_id for update;
  select * into p from public.booking_payment_intents where booking_id = p_booking_id for update;
  if p.stripe_session_id is null or p.stripe_session_id is distinct from p_session_id
    or p.amount_cents is distinct from p_amount_cents or p.currency is distinct from p_currency
    or b.organization_id is distinct from p.organization_id or b.event_id is distinct from p.event_id then
    raise exception 'Payment does not match booking' using errcode = '42501';
  end if;
  if p.state = 'paid' and b.status in ('confirmed','checked_in') then return public.booking_result(b.id); end if;
  if p.state <> 'pending' or b.status <> 'payment_pending' or b.reservation_id is null
    or not exists (select 1 from public.timeslot_assignments where reservation_id = b.reservation_id
      and organization_id = b.organization_id and event_id = b.event_id and pod_id = b.pod_id and timeslot = b.timeslot) then
    raise exception 'Booking hold unavailable; payment requires reconciliation' using errcode = '23514';
  end if;
  update public.booking_payment_intents set state = 'paid', paid_at = now() where booking_id = b.id;
  update public.customer_bookings set status = 'confirmed' where id = b.id;
  return public.booking_result(b.id);
end;
$$;
revoke all on function public.finalize_booking_payment(uuid,text,bigint,text) from public, anon, authenticated;
grant execute on function public.finalize_booking_payment(uuid,text,bigint,text) to service_role;

create or replace function public.expire_booking_checkout(p_booking_id uuid, p_session_id text)
returns void language plpgsql security invoker set search_path = public, pg_temp as $$
declare p public.booking_payment_intents%rowtype; b public.customer_bookings%rowtype;
begin
  if current_user <> 'service_role' then raise exception 'Service role required' using errcode = '42501'; end if;
  select * into p from public.booking_payment_intents where booking_id = p_booking_id;
  if not found then raise exception 'Unknown payment intent' using errcode = '42501'; end if;
  perform pg_advisory_xact_lock(hashtextextended('booking:' || p.organization_id || ':' || p.event_id, 0));
  select * into b from public.customer_bookings where id = p_booking_id for update;
  select * into p from public.booking_payment_intents where booking_id = p_booking_id for update;
  if p.stripe_session_id is null or p.stripe_session_id is distinct from p_session_id then raise exception 'Checkout does not match booking' using errcode = '42501'; end if;
  if p.state in ('paid','expired') then return; end if;
  if b.status <> 'payment_pending' then raise exception 'Booking state conflict' using errcode = '23514'; end if;
  update public.customer_bookings set status = 'expired', reservation_id = null, pod_id = null where id = b.id;
  update public.booking_payment_intents set state = 'expired' where booking_id = b.id;
  delete from public.timeslot_reservations where id = b.reservation_id and organization_id = p.organization_id;
end;
$$;
revoke all on function public.expire_booking_checkout(uuid,text) from public, anon, authenticated;
grant execute on function public.expire_booking_checkout(uuid,text) to service_role;
