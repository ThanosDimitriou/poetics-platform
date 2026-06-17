create extension if not exists pgcrypto;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

alter table public.organizations
  add column if not exists slug text,
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

update public.organizations
set slug = left(
  trim(both '-' from regexp_replace(lower(coalesce(name, 'org')), '[^a-z0-9]+', '-', 'g')) || '-' || left(id::text, 8),
  60
)
where slug is null or slug = '';

alter table public.organizations
  alter column slug set not null;

create unique index if not exists organizations_slug_key on public.organizations (slug);

drop trigger if exists organizations_set_updated_at on public.organizations;
create trigger organizations_set_updated_at
before update on public.organizations
for each row execute function public.set_updated_at();

alter table public.profiles
  add column if not exists avatar_url text,
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

drop trigger if exists profiles_set_updated_at on public.profiles;
create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

alter table public.organization_members
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists updated_at timestamptz not null default timezone('utc', now());

update public.organization_members
set id = gen_random_uuid()
where id is null;

alter table public.organization_members
  alter column id set not null;

create unique index if not exists organization_members_id_key on public.organization_members (id);

drop trigger if exists organization_members_set_updated_at on public.organization_members;
create trigger organization_members_set_updated_at
before update on public.organization_members
for each row execute function public.set_updated_at();

alter table public.pods
  add column if not exists status text not null default 'Inactive',
  add column if not exists notes text,
  add column if not exists updated_by text,
  add column if not exists sort_order integer not null default 0,
  add column if not exists x_position numeric,
  add column if not exists y_position numeric,
  add column if not exists launch_requested_at timestamptz,
  add column if not exists launched_by text,
  add column if not exists duration_minutes integer,
  add column if not exists last_experience_change_at timestamptz,
  add column if not exists last_experience_change_by text,
  add column if not exists headset_serial text,
  add column if not exists pod_code text,
  add column if not exists in_service_since date,
  add column if not exists health_status text;

update public.pods
set sort_order = ranked.sort_order
from (
  select id, row_number() over (partition by organization_id order by created_at, name) - 1 as sort_order
  from public.pods
) ranked
where public.pods.id = ranked.id
  and public.pods.sort_order = 0;

create index if not exists pods_org_sort_order_idx on public.pods (organization_id, sort_order);

drop trigger if exists pods_set_updated_at on public.pods;
create trigger pods_set_updated_at
before update on public.pods
for each row execute function public.set_updated_at();

alter table public.app_settings
  add column if not exists id uuid default gen_random_uuid(),
  add column if not exists created_at timestamptz not null default timezone('utc', now());

update public.app_settings
set id = gen_random_uuid()
where id is null;

alter table public.app_settings
  alter column id set not null,
  alter column value set default '';

create unique index if not exists app_settings_id_key on public.app_settings (id);

create table if not exists public.platform_admins (
  user_id uuid primary key,
  role text not null default 'platform_owner',
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.access_requests (
  id uuid primary key default gen_random_uuid(),
  email text not null,
  full_name text not null,
  requested_org_name text,
  message text,
  status text not null default 'pending',
  review_notes text,
  reviewed_at timestamptz,
  reviewed_by uuid,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists access_requests_status_created_idx
  on public.access_requests (status, created_at desc);

create table if not exists public.pending_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  email text not null,
  role public.app_role not null default 'station_manager',
  display_name text,
  invited_by uuid,
  token text,
  expires_at timestamptz,
  claimed_at timestamptz,
  created_via text not null default 'org',
  created_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists pending_invitations_email_organization_key
  on public.pending_invitations (lower(email), organization_id);
create unique index if not exists pending_invitations_token_key
  on public.pending_invitations (token)
  where token is not null;

create table if not exists public.experiences (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  name text not null,
  sort_order integer not null default 0,
  duration_minutes integer not null default 0,
  duration_seconds integer not null default 0,
  interactive boolean not null default false,
  status text not null default 'active',
  video_file_name text,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists experiences_org_sort_order_idx
  on public.experiences (organization_id, sort_order);

create table if not exists public.timeslot_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  name text not null,
  event_date date not null,
  start_time time not null,
  end_time time not null,
  slot_duration_minutes integer not null default 30,
  default_ticket_price numeric,
  is_active boolean not null default false,
  status text not null default 'upcoming',
  booking_mode text not null default 'timeslot',
  is_flat_fee boolean not null default false,
  flat_fee_amount numeric,
  requires_prepayment boolean not null default false,
  kiosk_mode boolean not null default false,
  series_id uuid,
  series_name text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists timeslot_events_org_date_idx
  on public.timeslot_events (organization_id, event_date desc);

drop trigger if exists timeslot_events_set_updated_at on public.timeslot_events;
create trigger timeslot_events_set_updated_at
before update on public.timeslot_events
for each row execute function public.set_updated_at();

create table if not exists public.event_experiences (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  event_id uuid not null references public.timeslot_events(id) on delete cascade,
  experience_id uuid not null references public.experiences(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists event_experiences_event_experience_key
  on public.event_experiences (event_id, experience_id);

create table if not exists public.event_pods (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  event_id uuid not null references public.timeslot_events(id) on delete cascade,
  pod_id uuid not null references public.pods(id) on delete cascade,
  created_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists event_pods_event_pod_key
  on public.event_pods (event_id, pod_id);

create table if not exists public.booking_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  event_id uuid not null references public.timeslot_events(id) on delete cascade,
  token text not null unique,
  is_active boolean not null default true,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists booking_tokens_event_idx on public.booking_tokens (event_id);

create table if not exists public.timeslot_reservations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  event_id uuid references public.timeslot_events(id) on delete cascade,
  guest_name text not null,
  film text not null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create index if not exists timeslot_reservations_event_idx on public.timeslot_reservations (event_id);

drop trigger if exists timeslot_reservations_set_updated_at on public.timeslot_reservations;
create trigger timeslot_reservations_set_updated_at
before update on public.timeslot_reservations
for each row execute function public.set_updated_at();

create table if not exists public.timeslot_assignments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  reservation_id uuid not null references public.timeslot_reservations(id) on delete cascade,
  pod_id uuid not null references public.pods(id) on delete cascade,
  event_id uuid references public.timeslot_events(id) on delete cascade,
  timeslot time not null,
  ticket_price numeric,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists timeslot_assignments_reservation_idx on public.timeslot_assignments (reservation_id);
create index if not exists timeslot_assignments_event_pod_slot_idx on public.timeslot_assignments (event_id, pod_id, timeslot);

create table if not exists public.timeslot_blocked_slots (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  pod_id uuid not null references public.pods(id) on delete cascade,
  event_id uuid references public.timeslot_events(id) on delete cascade,
  timeslot time not null,
  created_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists timeslot_blocked_slots_event_pod_slot_key
  on public.timeslot_blocked_slots (event_id, pod_id, timeslot);

create table if not exists public.customer_bookings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid references public.organizations(id) on delete cascade,
  event_id uuid not null references public.timeslot_events(id) on delete cascade,
  experience_id uuid not null references public.experiences(id) on delete restrict,
  reservation_id uuid references public.timeslot_reservations(id) on delete set null,
  pod_id uuid references public.pods(id) on delete set null,
  booking_code text not null,
  guest_name text not null,
  guest_email text not null,
  timeslot time not null,
  status text not null default 'confirmed',
  client_local_date date,
  client_local_time time,
  checked_in_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create unique index if not exists customer_bookings_booking_code_key on public.customer_bookings (booking_code);
create index if not exists customer_bookings_org_event_idx on public.customer_bookings (organization_id, event_id);

alter table public.platform_admins enable row level security;
alter table public.access_requests enable row level security;
alter table public.pending_invitations enable row level security;
alter table public.experiences enable row level security;
alter table public.timeslot_events enable row level security;
alter table public.event_experiences enable row level security;
alter table public.event_pods enable row level security;
alter table public.booking_tokens enable row level security;
alter table public.timeslot_reservations enable row level security;
alter table public.timeslot_assignments enable row level security;
alter table public.timeslot_blocked_slots enable row level security;
alter table public.customer_bookings enable row level security;

drop policy if exists "Platform admins can read themselves" on public.platform_admins;
create policy "Platform admins can read themselves"
on public.platform_admins
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Anyone can create access requests" on public.access_requests;
create policy "Anyone can create access requests"
on public.access_requests
for insert
to anon, authenticated
with check (true);

drop policy if exists "Platform admins can read access requests" on public.access_requests;
create policy "Platform admins can read access requests"
on public.access_requests
for select
to authenticated
using (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()));

drop policy if exists "Platform admins can update access requests" on public.access_requests;
create policy "Platform admins can update access requests"
on public.access_requests
for update
to authenticated
using (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()))
with check (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()));

drop policy if exists "Platform admins can create organizations" on public.organizations;
create policy "Platform admins can create organizations"
on public.organizations
for insert
to authenticated
with check (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()));

drop policy if exists "Platform admins can update organizations" on public.organizations;
create policy "Platform admins can update organizations"
on public.organizations
for update
to authenticated
using (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()))
with check (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()));

drop policy if exists "Platform admins can delete organizations" on public.organizations;
create policy "Platform admins can delete organizations"
on public.organizations
for delete
to authenticated
using (exists (select 1 from public.platform_admins pa where pa.user_id = auth.uid()));

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles
for select
to authenticated
using (id = auth.uid());

drop policy if exists "Org admins can read member profiles" on public.profiles;
create policy "Org admins can read member profiles"
on public.profiles
for select
to authenticated
using (
  exists (
    select 1
    from public.organization_members viewer
    join public.organization_members subject_member
      on subject_member.organization_id = viewer.organization_id
    where viewer.user_id = auth.uid()
      and subject_member.user_id = profiles.id
  )
);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
on public.profiles
for update
to authenticated
using (id = auth.uid())
with check (id = auth.uid());

drop policy if exists "Organization members can read own membership" on public.organization_members;
create policy "Organization members can read own membership"
on public.organization_members
for select
to authenticated
using (user_id = auth.uid());

drop policy if exists "Organization admins can read members" on public.organization_members;
create policy "Organization admins can read members"
on public.organization_members
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization admins can create members" on public.organization_members;
create policy "Organization admins can create members"
on public.organization_members
for insert
to authenticated
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization admins can update members" on public.organization_members;
create policy "Organization admins can update members"
on public.organization_members
for update
to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization admins can delete members" on public.organization_members;
create policy "Organization admins can delete members"
on public.organization_members
for delete
to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can read pending invitations" on public.pending_invitations;
create policy "Organization members can read pending invitations"
on public.pending_invitations
for select
to authenticated
using (
  public.is_org_member(auth.uid(), organization_id)
  or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
);

drop policy if exists "Organization admins can manage pending invitations" on public.pending_invitations;
create policy "Organization admins can manage pending invitations"
on public.pending_invitations
for all
to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can read experiences" on public.experiences;
create policy "Organization members can read experiences"
on public.experiences
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage experiences" on public.experiences;
create policy "Organization members can manage experiences"
on public.experiences
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read timeslot events" on public.timeslot_events;
create policy "Organization members can read timeslot events"
on public.timeslot_events
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage timeslot events" on public.timeslot_events;
create policy "Organization members can manage timeslot events"
on public.timeslot_events
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read event experiences" on public.event_experiences;
create policy "Organization members can read event experiences"
on public.event_experiences
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage event experiences" on public.event_experiences;
create policy "Organization members can manage event experiences"
on public.event_experiences
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read event pods" on public.event_pods;
create policy "Organization members can read event pods"
on public.event_pods
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage event pods" on public.event_pods;
create policy "Organization members can manage event pods"
on public.event_pods
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read booking tokens" on public.booking_tokens;
create policy "Organization members can read booking tokens"
on public.booking_tokens
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage booking tokens" on public.booking_tokens;
create policy "Organization members can manage booking tokens"
on public.booking_tokens
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read reservations" on public.timeslot_reservations;
create policy "Organization members can read reservations"
on public.timeslot_reservations
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage reservations" on public.timeslot_reservations;
create policy "Organization members can manage reservations"
on public.timeslot_reservations
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read assignments" on public.timeslot_assignments;
create policy "Organization members can read assignments"
on public.timeslot_assignments
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage assignments" on public.timeslot_assignments;
create policy "Organization members can manage assignments"
on public.timeslot_assignments
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read blocked slots" on public.timeslot_blocked_slots;
create policy "Organization members can read blocked slots"
on public.timeslot_blocked_slots
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage blocked slots" on public.timeslot_blocked_slots;
create policy "Organization members can manage blocked slots"
on public.timeslot_blocked_slots
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read customer bookings" on public.customer_bookings;
create policy "Organization members can read customer bookings"
on public.customer_bookings
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can manage customer bookings" on public.customer_bookings;
create policy "Organization members can manage customer bookings"
on public.customer_bookings
for all
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Public can read active booking tokens" on public.booking_tokens;
create policy "Public can read active booking tokens"
on public.booking_tokens
for select
to anon
using (is_active = true);

create or replace function public.get_org_member_providers(_org_id uuid)
returns table(user_id uuid, providers text[], last_sign_in_at timestamptz)
language sql
security definer
set search_path = public, auth
as $$
  select
    member.user_id,
    coalesce(array_agg(distinct identity.provider) filter (where identity.provider is not null), '{}'::text[]) as providers,
    max(users.last_sign_in_at) as last_sign_in_at
  from public.organization_members member
  left join auth.identities identity on identity.user_id = member.user_id
  left join auth.users users on users.id = member.user_id
  where member.organization_id = _org_id
    and public.is_org_member(auth.uid(), member.organization_id)
  group by member.user_id;
$$;

grant execute on function public.get_org_member_providers(uuid) to authenticated;

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'experiences',
    'timeslot_events',
    'event_experiences',
    'event_pods',
    'booking_tokens',
    'timeslot_reservations',
    'timeslot_assignments',
    'timeslot_blocked_slots',
    'customer_bookings',
    'pending_invitations',
    'access_requests'
  ] loop
    begin
      execute format('alter publication supabase_realtime add table public.%I', table_name);
    exception
      when duplicate_object then null;
      when undefined_object then null;
    end;
  end loop;
end;
$$;