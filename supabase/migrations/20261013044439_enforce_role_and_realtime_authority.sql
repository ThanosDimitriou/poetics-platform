-- B7: application roles are enforced on the write path, including invitation
-- claims made by existing service-role Edge Functions. No historical backfill.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

alter table public.pending_invitations add column role_authorized_by uuid;
comment on column public.pending_invitations.role_authorized_by is
  'Trigger-attested issuer; historical NULL invitations must be reissued before a service-role membership grant.';

create function private.guard_invitation_authority()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  actor uuid := auth.uid();
  actor_role public.app_role;
  execution_role text := current_setting('role', true);
begin
  -- Migration owner may maintain historical rows, but never implicitly attest
  -- an old invitation. API roles cannot assume the migration-owner role.
  if execution_role not in ('authenticated', 'anon', 'service_role') then
    if tg_op = 'DELETE' then return old; end if;
    new.role_authorized_by := null;
    return new;
  end if;

  if tg_op = 'UPDATE' and new.organization_id is distinct from old.organization_id then
    raise exception 'Invitation organization is immutable' using errcode = '42501';
  end if;
  if execution_role = 'service_role' then
    -- Both claim-invitation and accept-invite mark claimed_at after membership
    -- creation. Preserve attestation only for this restricted metadata update.
    if tg_op = 'UPDATE'
      and (to_jsonb(new) - 'claimed_at') = (to_jsonb(old) - 'claimed_at') then
      return new;
    end if;
    if tg_op = 'DELETE' then return old; end if;
    -- approve-access-request has already authenticated this platform caller.
    -- Even service-created invitations must name a currently authorized issuer.
    actor := new.invited_by;
  end if;

  actor_role := public.org_role(actor, case when tg_op = 'DELETE' then old.organization_id else new.organization_id end);
  if actor_role is null or actor_role not in ('admin', 'super_admin') then
    raise exception 'Invitation administrator required' using errcode = '42501';
  end if;
  if actor_role = 'admin' and (
    (tg_op <> 'INSERT' and old.role = 'super_admin')
    or (tg_op <> 'DELETE' and new.role = 'super_admin')
  ) then
    raise exception 'Only an owner may manage owner invitations' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  -- Never trust client-supplied invited_by/attestation, including attempted
  -- impersonation of a platform owner or modification of a previous invite.
  new.invited_by := actor;
  new.role_authorized_by := actor;
  return new;
end;
$$;
revoke all on function private.guard_invitation_authority() from public, anon, authenticated, service_role;
create trigger guard_invitation_authority before insert or update or delete
  on public.pending_invitations for each row execute function private.guard_invitation_authority();

create function private.guard_membership_authority()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
  actor uuid := auth.uid();
  actor_role public.app_role;
  execution_role text := current_setting('role', true);
  tenant uuid := case when tg_op = 'DELETE' then old.organization_id else new.organization_id end;
  issuer uuid;
begin
  if tg_op = 'UPDATE' and (new.organization_id is distinct from old.organization_id or new.user_id is distinct from old.user_id) then
    raise exception 'Membership identity and organization are immutable' using errcode = '42501';
  end if;

  -- A real row write serializes all membership mutations for this organization.
  -- Unlike an advisory lock or read-only row lock, it also causes serialization
  -- failure at repeatable-read/serializable isolation rather than a stale owner
  -- count after waiting. Under READ COMMITTED the following statements see the
  -- committed predecessor. Native multi-connection verification is still needed.
  update public.organizations set updated_at = clock_timestamp() where id = tenant;
  if not found then
    -- Organization deletion legitimately cascades all memberships away.
    if tg_op = 'DELETE' then return old; end if;
    raise exception 'Organization required' using errcode = '23503';
  end if;

  if execution_role in ('authenticated', 'anon') then
    actor_role := public.org_role(actor, tenant);
    if actor_role is null or actor_role not in ('admin','super_admin') then
      raise exception 'Membership administrator required' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.user_id = actor and new.role is distinct from old.role then
      raise exception 'Cannot change your own role' using errcode = '42501';
    end if;
    if tg_op = 'DELETE' and old.user_id = actor then
      raise exception 'Cannot remove your own membership' using errcode = '42501';
    end if;
    if actor_role = 'admin' and (
      (tg_op <> 'INSERT' and old.role = 'super_admin')
      or (tg_op <> 'DELETE' and new.role = 'super_admin')
    ) then
      raise exception 'Only an owner may manage owner memberships' using errcode = '42501';
    end if;
  elsif execution_role = 'service_role' and (
    tg_op = 'INSERT' or (tg_op = 'UPDATE' and new.role is distinct from old.role)
  ) then
    -- Service clients in claim-invitation/accept-invite have no caller JWT in
    -- auth.uid(). Require an attested, unclaimed, unexpired invitation matching
    -- the auth.users email and requested role. Recheck current issuer authority,
    -- so demoting an issuer invalidates outstanding privileged invitations.
    select invite.role_authorized_by into issuer
    from public.pending_invitations invite
    join auth.users target on target.id = new.user_id and lower(target.email) = lower(invite.email)
    where invite.organization_id = tenant and invite.role = new.role
      and invite.claimed_at is null and (invite.expires_at is null or invite.expires_at > clock_timestamp())
      and invite.role_authorized_by is not null
      and public.is_org_admin_or_above(invite.role_authorized_by, tenant)
      and (new.role <> 'super_admin' or public.is_org_super_admin(invite.role_authorized_by, tenant))
    limit 1;
    if issuer is null then
      raise exception 'Authorized current invitation required for membership grant' using errcode = '42501';
    end if;
    if tg_op = 'UPDATE' and old.role = 'super_admin' and not public.is_org_super_admin(issuer, tenant) then
      raise exception 'Only an owner invitation may change an owner membership' using errcode = '42501';
    end if;
    -- Reinviting oneself must not bypass the direct self-role-change guard.
    if tg_op = 'UPDATE' and issuer = old.user_id then
      raise exception 'Cannot change your own role through an invitation' using errcode = '42501';
    end if;
  end if;

  if tg_op <> 'INSERT' and old.role = 'super_admin'
    and (tg_op = 'DELETE' or new.role <> 'super_admin')
    and not exists (
      select 1 from public.organization_members
      where organization_id = tenant and role = 'super_admin' and user_id <> old.user_id
    ) then
    -- A hidden global platform owner is not counted as a concrete tenant owner.
    -- They can bootstrap an ownerless organization, not orphan an owned one.
    raise exception 'Cannot remove the last organization owner' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function private.guard_membership_authority() from public, anon, authenticated, service_role;
create trigger guard_membership_authority before insert or update or delete
  on public.organization_members for each row execute function private.guard_membership_authority();

-- B1: Realtime authorization is cached per topic/extension at channel join.
-- event/payload are NOT per-message authorization boundaries. Thus devices may
-- publish presence on pods:{org}, but NOT any broadcast (including telemetry).
-- Telemetry remains authoritative via heartbeat. A separate telemetry topic is
-- needed before allowing device broadcasts without permitting command broadcasts.
create function private.pods_topic_org(topic text)
returns uuid language sql immutable set search_path = pg_catalog as $$
  select case when topic ~ '^pods:[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    then substring(topic from 6)::uuid else null end;
$$;
create function private.is_bound_realtime_device(tenant uuid)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
  select coalesce(auth.jwt()->'app_metadata'->>'is_device' = 'true', false)
    and auth.jwt()->'app_metadata'->>'organization_id' = tenant::text
    and exists (
      select 1 from public.pod_devices device
      where device.id::text = auth.jwt()->'app_metadata'->>'device_id'
        and device.organization_id = tenant and device.auth_user_id = auth.uid()
        and device.paired_at is not null and device.device_token_hash is not null
        and device.realtime_enabled
    );
$$;
revoke all on function private.pods_topic_org(text), private.is_bound_realtime_device(uuid) from public, anon, authenticated, service_role;
grant usage on schema private to authenticated;
grant execute on function private.pods_topic_org(text), private.is_bound_realtime_device(uuid) to authenticated;

-- Managed Supabase already enables RLS on this table. Do not ALTER its ownership
-- or RLS setting: only policy management is supported on the managed schema.
drop policy if exists "Pods live channel receive" on realtime.messages;
drop policy if exists "Pods live channel send" on realtime.messages;
create policy "Pods live channel receive" on realtime.messages for select to authenticated
using (
  extension in ('broadcast','presence') and (
    (coalesce(auth.jwt()->'app_metadata'->>'is_device','false') <> 'true'
      and private.pods_topic_org(realtime.topic()) is not null
      and public.is_org_member(auth.uid(), private.pods_topic_org(realtime.topic())))
    or private.is_bound_realtime_device(private.pods_topic_org(realtime.topic()))
  )
);
create policy "Pods live channel send" on realtime.messages for insert to authenticated
with check (
  private.pods_topic_org(realtime.topic()) is not null and (
    (extension = 'presence' and (
      (coalesce(auth.jwt()->'app_metadata'->>'is_device','false') <> 'true'
        and public.is_org_member(auth.uid(), private.pods_topic_org(realtime.topic())))
      or private.is_bound_realtime_device(private.pods_topic_org(realtime.topic()))
    ))
    or (extension = 'broadcast'
      and coalesce(auth.jwt()->'app_metadata'->>'is_device','false') <> 'true'
      and public.is_org_admin_or_above(auth.uid(), private.pods_topic_org(realtime.topic())))
  )
);
