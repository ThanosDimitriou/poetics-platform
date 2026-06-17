create table if not exists public.pod_devices (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  pod_id uuid references public.pods(id) on delete set null,
  pair_code text unique,
  paired_at timestamptz,
  auth_user_id uuid,
  device_token_hash text,
  token_salt text,
  serial text,
  model text not null default 'quest',
  firmware_version text,
  status text not null default 'offline',
  last_seen_at timestamptz,
  boot_id text,
  telemetry_seq bigint,
  device_monotonic_ms bigint,
  current_experience_id uuid,
  playback_state text not null default 'idle',
  playback_position_ms bigint,
  playback_duration_ms bigint,
  playback_position_seconds integer not null default 0,
  playback_duration_seconds integer not null default 0,
  battery_percent integer,
  is_charging boolean,
  temperature_celsius numeric(5, 2),
  realtime_topic text,
  realtime_enabled boolean not null default false,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.pod_device_telemetry (
  device_id uuid primary key references public.pod_devices(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  pod_id uuid references public.pods(id) on delete set null,
  battery_percent integer,
  is_charging boolean,
  temperature_celsius numeric(5, 2),
  playback_state text not null default 'idle',
  current_experience_id uuid,
  playback_position_seconds integer not null default 0,
  playback_duration_seconds integer not null default 0,
  playback_position_ms bigint,
  playback_duration_ms bigint,
  boot_id text,
  telemetry_seq bigint,
  device_monotonic_ms bigint,
  subtitle_tracks text[] not null default '{}',
  heartbeat_at timestamptz not null default timezone('utc', now()),
  received_at timestamptz,
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.pod_device_commands (
  id uuid primary key default gen_random_uuid(),
  device_id uuid not null references public.pod_devices(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  command text not null,
  payload jsonb not null default '{}'::jsonb,
  status text not null default 'queued',
  requested_by uuid,
  requested_at timestamptz not null default timezone('utc', now()),
  expires_at timestamptz,
  received_at timestamptz,
  started_at timestamptz,
  acked_at timestamptz,
  failed_at timestamptz,
  error text
);

create index if not exists pod_devices_org_idx on public.pod_devices (organization_id);
create index if not exists pod_devices_pod_idx on public.pod_devices (pod_id);
create index if not exists pod_device_commands_queue_idx on public.pod_device_commands (device_id, status, requested_at);
create index if not exists pod_device_commands_expiry_idx on public.pod_device_commands (status, expires_at);

alter table public.pod_devices enable row level security;
alter table public.pod_device_telemetry enable row level security;
alter table public.pod_device_commands enable row level security;

drop policy if exists "Organization members can read devices" on public.pod_devices;
create policy "Organization members can read devices"
on public.pod_devices
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read telemetry" on public.pod_device_telemetry;
create policy "Organization members can read telemetry"
on public.pod_device_telemetry
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read commands" on public.pod_device_commands;
create policy "Organization members can read commands"
on public.pod_device_commands
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can create commands" on public.pod_device_commands;
create policy "Organization members can create commands"
on public.pod_device_commands
for insert
to authenticated
with check (public.is_org_member(auth.uid(), organization_id));