alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.pods enable row level security;
alter table public.app_settings enable row level security;

create or replace function public.is_org_member(request_user_id uuid, request_organization_id uuid)
returns boolean
language sql
stable
as $$
  select exists (
    select 1
    from public.organization_members member
    where member.user_id = request_user_id
      and member.organization_id = request_organization_id
  );
$$;

drop policy if exists "Organization members can read organizations" on public.organizations;
create policy "Organization members can read organizations"
on public.organizations
for select
to authenticated
using (public.is_org_member(auth.uid(), id));

drop policy if exists "Organization members can read pods" on public.pods;
create policy "Organization members can read pods"
on public.pods
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can update pods" on public.pods;
create policy "Organization members can update pods"
on public.pods
for update
to authenticated
using (public.is_org_member(auth.uid(), organization_id))
with check (public.is_org_member(auth.uid(), organization_id));

drop policy if exists "Organization members can read app settings" on public.app_settings;
create policy "Organization members can read app settings"
on public.app_settings
for select
to authenticated
using (public.is_org_member(auth.uid(), organization_id));