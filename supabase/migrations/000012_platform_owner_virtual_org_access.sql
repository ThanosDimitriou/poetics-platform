create or replace function public.is_platform_owner(request_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.platform_admins admin
    where admin.user_id = request_user_id
      and admin.role = 'platform_owner'
  );
$$;

create or replace function public.is_org_member(request_user_id uuid, request_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.is_platform_owner(request_user_id)
    or exists (
      select 1
      from public.organization_members member
      where member.user_id = request_user_id
        and member.organization_id = request_organization_id
    );
$$;

create or replace function public.org_role(request_user_id uuid, request_organization_id uuid)
returns public.app_role
language sql
stable
security definer
set search_path = public
as $$
  select case
    when public.is_platform_owner(request_user_id) then 'super_admin'::public.app_role
    else (
      select member.role
      from public.organization_members member
      where member.user_id = request_user_id
        and member.organization_id = request_organization_id
      limit 1
    )
  end;
$$;

create or replace function public.is_org_admin_or_above(request_user_id uuid, request_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.is_platform_owner(request_user_id)
      or public.org_role(request_user_id, request_organization_id) in ('super_admin', 'admin'),
    false
  );
$$;

create or replace function public.is_org_super_admin(request_user_id uuid, request_organization_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    public.is_platform_owner(request_user_id)
      or public.org_role(request_user_id, request_organization_id) = 'super_admin',
    false
  );
$$;

grant execute on function public.is_platform_owner(uuid) to authenticated;
grant execute on function public.is_org_member(uuid, uuid) to authenticated;
grant execute on function public.org_role(uuid, uuid) to authenticated;
grant execute on function public.is_org_admin_or_above(uuid, uuid) to authenticated;
grant execute on function public.is_org_super_admin(uuid, uuid) to authenticated;