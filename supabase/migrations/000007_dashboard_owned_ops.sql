do $$
begin
  if not exists (
    select 1
    from pg_type
    where typname = 'app_role'
      and typnamespace = 'public'::regnamespace
  ) then
    create type public.app_role as enum ('super_admin', 'admin', 'station_manager');
  end if;
end
$$;

alter table public.organization_members
  add column if not exists display_name text;

update public.organization_members
set role = 'station_manager'
where role not in ('super_admin', 'admin', 'station_manager');

alter table public.organization_members
  alter column role drop default;

alter table public.organization_members
  alter column role type public.app_role
  using role::public.app_role;

alter table public.organization_members
  alter column role set default 'station_manager';

create or replace function public.org_role(request_user_id uuid, request_organization_id uuid)
returns public.app_role
language sql
stable
as $$
  select member.role
  from public.organization_members member
  where member.user_id = request_user_id
    and member.organization_id = request_organization_id
  limit 1;
$$;

create or replace function public.is_org_admin_or_above(request_user_id uuid, request_organization_id uuid)
returns boolean
language sql
stable
as $$
  select coalesce(
    public.org_role(request_user_id, request_organization_id) in ('super_admin', 'admin'),
    false
  );
$$;

create or replace function public.is_org_super_admin(request_user_id uuid, request_organization_id uuid)
returns boolean
language sql
stable
as $$
  select coalesce(public.org_role(request_user_id, request_organization_id) = 'super_admin', false);
$$;

create table if not exists public.setup_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  pod_id uuid not null references public.pods(id) on delete cascade,
  guest_name text not null,
  experience text not null default '',
  notes text not null default '',
  status text not null default 'pending',
  requested_by text not null,
  requested_at timestamptz not null default timezone('utc', now()),
  acknowledged_by text,
  acknowledged_at timestamptz,
  completed_by text,
  completed_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

create index if not exists setup_requests_org_status_idx
  on public.setup_requests (organization_id, status, requested_at);

alter table public.setup_requests enable row level security;

drop policy if exists "Organization members can create pods" on public.pods;
create policy "Organization members can create pods"
on public.pods
for insert
to authenticated
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can delete pods" on public.pods;
create policy "Organization members can delete pods"
on public.pods
for delete
to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can update pods" on public.pods;
create policy "Organization members can update pods"
on public.pods
for update
to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can create devices" on public.pod_devices;
create policy "Organization members can create devices"
on public.pod_devices
for insert
to authenticated
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can update devices" on public.pod_devices;
create policy "Organization members can update devices"
on public.pod_devices
for update
to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id))
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can delete devices" on public.pod_devices;
create policy "Organization members can delete devices"
on public.pod_devices
for delete
to authenticated
using (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can create commands" on public.pod_device_commands;
create policy "Organization members can create commands"
on public.pod_device_commands
for insert
to authenticated
with check (public.is_org_admin_or_above(auth.uid(), organization_id));

drop policy if exists "Organization members can read setup requests" on public.setup_requests;
create policy "Organization members can read setup requests"
on public.setup_requests
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can create setup requests" on public.setup_requests;
create policy "Organization members can create setup requests"
on public.setup_requests
for insert
to authenticated
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can update setup requests" on public.setup_requests;
create policy "Organization members can update setup requests"
on public.setup_requests
for update
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));