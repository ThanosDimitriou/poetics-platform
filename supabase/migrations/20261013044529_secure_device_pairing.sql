-- Raw pairing codes are returned once to a tenant administrator, never stored in
-- member-readable device rows. Existing paired devices/tokens are not rewritten.
create schema if not exists pairing_private;
revoke all on schema pairing_private from public, anon, authenticated;

alter table public.pod_devices add column pair_code_expires_at timestamptz;
alter table public.pod_devices add column pairing_pod_id uuid;
alter table public.pod_devices add column retired_at timestamptz;
alter table public.pod_devices add column replaced_by_device_id uuid;
alter table public.pod_devices add constraint pod_devices_replacement_tenant_fkey
  foreign key (replaced_by_device_id, organization_id) references public.pod_devices(id, organization_id)
  on delete set null (replaced_by_device_id);
alter table public.pod_devices add constraint pod_devices_pairing_pod_tenant_fkey
  foreign key (pairing_pod_id, organization_id) references public.pods(id, organization_id)
  on delete cascade;
create index pod_devices_pending_pairing_pod_idx on public.pod_devices(organization_id, pairing_pod_id)
  where paired_at is null;

create table pairing_private.enrollments (
  device_id uuid primary key references public.pod_devices(id) on delete cascade,
  code_hash text not null unique,
  issued_at timestamptz not null,
  expires_at timestamptz not null,
  claim_id uuid,
  claim_expires_at timestamptz,
  -- Stable, preallocated GoTrue ID makes provisioning retryable after a crash
  -- between Auth user creation and session minting. No orphan-email lookup.
  auth_user_id uuid not null default gen_random_uuid(),
  replaces_device_id uuid references public.pod_devices(id) on delete set null,
  attempt_window_started_at timestamptz,
  attempts integer not null default 0,
  consumed_at timestamptz,
  check (expires_at > issued_at and expires_at <= issued_at + interval '15 minutes')
);
create table pairing_private.attempt_budgets (
  budget_key text primary key,
  window_started_at timestamptz not null,
  attempts integer not null
);
alter table pairing_private.enrollments enable row level security;
alter table pairing_private.attempt_budgets enable row level security;
revoke all on all tables in schema pairing_private from public, anon, authenticated;

create function pairing_private.take_budget(p_key text, p_limit integer)
returns boolean language plpgsql security definer set search_path = pg_catalog, pairing_private as $$
declare used integer;
begin
  insert into pairing_private.attempt_budgets values (p_key, clock_timestamp(), 1)
  on conflict (budget_key) do update set
    window_started_at = case when attempt_budgets.window_started_at <= clock_timestamp() - interval '1 minute'
      then clock_timestamp() else attempt_budgets.window_started_at end,
    attempts = case when attempt_budgets.window_started_at <= clock_timestamp() - interval '1 minute'
      then 1 else least(attempt_budgets.attempts + 1, p_limit + 1) end
  returning attempts into used;
  return used <= p_limit;
end;
$$;
revoke all on function pairing_private.take_budget(text, integer) from public, anon, authenticated;

-- Authenticated clients can reassign a device's pod (under existing admin RLS),
-- but cannot mint codes, token hashes, paired_at, auth identities, or claim data.
revoke insert, update on public.pod_devices from public, anon, authenticated;
grant update (pod_id) on public.pod_devices to authenticated;

create function public.issue_device_pair_code(
  p_organization_id uuid, p_pod_id uuid default null, p_model text default 'quest_3', p_device_id uuid default null
) returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pairing_private as $$
declare target uuid := p_pod_id; replacement uuid; dev public.pod_devices%rowtype; code text; stamp timestamptz := clock_timestamp();
begin
  if auth.uid() is null or not public.is_org_admin_or_above(auth.uid(), p_organization_id) then
    raise exception 'Organization administrator required' using errcode = '42501';
  end if;
  if p_device_id is not null then
    select * into dev from public.pod_devices where id = p_device_id and organization_id = p_organization_id and retired_at is null;
    if not found then raise exception 'Unknown device' using errcode = '42501'; end if;
    target := coalesce(target, dev.pairing_pod_id, dev.pod_id);
    if dev.paired_at is not null then
      replacement := dev.id;
    else
      select replaces_device_id into replacement from pairing_private.enrollments where device_id = dev.id;
    end if;
  end if;
  if target is not null and not exists(select 1 from public.pods where id = target and organization_id = p_organization_id) then
    raise exception 'Pod does not belong to organization' using errcode = '42501';
  end if;
  if p_model is null or length(trim(p_model)) not between 1 and 80 then raise exception 'Invalid model' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('pair:' || p_organization_id || ':' || coalesce(target::text, replacement::text, p_device_id::text, auth.uid()::text), 0));
  if not pairing_private.take_budget('issue:' || p_organization_id, 30) then
    return jsonb_build_object('status', 'throttled', 'retry_after', 60);
  end if;
  -- Reuse an unpaired enrollment; a paired row remains intact until final claim.
  select * into dev from public.pod_devices d where d.organization_id = p_organization_id and d.paired_at is null and d.retired_at is null
    and ((target is not null and (d.pairing_pod_id = target or d.pod_id = target))
      or (target is null and (d.id = p_device_id or (replacement is not null and exists(
        select 1 from pairing_private.enrollments e where e.device_id = d.id and e.replaces_device_id = replacement)))))
    order by d.created_at desc limit 1 for update;
  stamp := clock_timestamp();
  if found then
    perform 1 from pairing_private.enrollments where device_id = dev.id for update;
    stamp := clock_timestamp();
    if exists(select 1 from pairing_private.enrollments where device_id = dev.id and claim_id is not null and claim_expires_at > stamp) then
      return jsonb_build_object('status', 'busy');
    end if;
    update public.pod_devices set pair_code = null, paired_at = null, pod_id = null,
      pairing_pod_id = target, pair_code_expires_at = stamp + interval '10 minutes', model = trim(p_model)
      where id = dev.id;
  else
    insert into public.pod_devices(organization_id, pairing_pod_id, model, pair_code_expires_at)
      values(p_organization_id, target, trim(p_model), stamp + interval '10 minutes') returning * into dev;
  end if;
  -- UUID v4's first 32 bits are random; no client entropy or caller-chosen code.
  loop
    code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    begin
      insert into pairing_private.enrollments(device_id, code_hash, issued_at, expires_at, replaces_device_id)
      values(dev.id, encode(sha256(convert_to(code, 'UTF8')), 'hex'), stamp, stamp + interval '10 minutes', replacement)
      on conflict (device_id) do update set code_hash = excluded.code_hash, issued_at = excluded.issued_at,
        expires_at = excluded.expires_at, claim_id = null, claim_expires_at = null, consumed_at = null,
        replaces_device_id = coalesce(excluded.replaces_device_id, pairing_private.enrollments.replaces_device_id),
        attempt_window_started_at = null, attempts = 0;
      exit;
    exception when unique_violation then null;
    end;
  end loop;
  return jsonb_build_object('status', 'issued', 'device_id', dev.id, 'pair_code', code, 'expires_at', stamp + interval '10 minutes');
end;
$$;
revoke all on function public.issue_device_pair_code(uuid, uuid, text, uuid) from public, anon;
grant execute on function public.issue_device_pair_code(uuid, uuid, text, uuid) to authenticated;

create function public.begin_device_pairing(p_code text, p_claim_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pairing_private as $$
declare enrollment pairing_private.enrollments%rowtype; dev public.pod_devices%rowtype; stamp timestamptz := clock_timestamp();
begin
  if p_code is null or p_code !~ '^[0-9A-F]{8}$' or p_claim_id is null then return jsonb_build_object('status', 'invalid'); end if;
  -- Exactly 256 possible anonymous bucket keys; arbitrary inputs cannot grow the
  -- budget table. A rejected prefix never consumes an org/global claim budget.
  if not pairing_private.take_budget('claim:prefix:' || substr(p_code, 1, 2), 8) then
    return jsonb_build_object('status', 'throttled', 'retry_after', 60);
  end if;
  select * into enrollment from pairing_private.enrollments
    where code_hash = encode(sha256(convert_to(p_code, 'UTF8')), 'hex') for update;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  stamp := clock_timestamp();
  if enrollment.consumed_at is not null then return jsonb_build_object('status', 'used'); end if;
  if enrollment.expires_at <= stamp then return jsonb_build_object('status', 'expired'); end if;
  if enrollment.claim_id is not null and enrollment.claim_expires_at > stamp then return jsonb_build_object('status', 'busy'); end if;
  select * into dev from public.pod_devices where id = enrollment.device_id and paired_at is null and retired_at is null;
  if not found then return jsonb_build_object('status', 'used'); end if;
  if dev.pairing_pod_id is not null and not exists(select 1 from public.pods where id = dev.pairing_pod_id and organization_id = dev.organization_id) then
    return jsonb_build_object('status', 'invalid');
  end if;
  -- Budget eligible existing codes only. Misses, expired/used codes and busy
  -- leases cannot drain another tenant's mint budget. Per-code state lives on
  -- the enrollment row, and org keys can only come from authenticated DB rows.
  if enrollment.attempt_window_started_at > stamp - interval '1 minute' and enrollment.attempts >= 5 then
    return jsonb_build_object('status', 'throttled', 'retry_after', 60);
  end if;
  if not pairing_private.take_budget('claim:org:' || dev.organization_id, 20) then
    return jsonb_build_object('status', 'throttled', 'retry_after', 60);
  end if;
  -- Last-resort platform Auth-cost cap, not a public-endpoint DoS guarantee.
  -- A trusted edge/WAF request limit remains a deployment requirement.
  if not pairing_private.take_budget('claim:global', 60) then
    return jsonb_build_object('status', 'throttled', 'retry_after', 60);
  end if;
  update pairing_private.enrollments set claim_id = p_claim_id, claim_expires_at = stamp + interval '2 minutes',
    attempts = case when attempt_window_started_at > stamp - interval '1 minute' then attempts + 1 else 1 end,
    attempt_window_started_at = case when attempt_window_started_at > stamp - interval '1 minute' then attempt_window_started_at else stamp end
    where device_id = dev.id;
  return jsonb_build_object('status', 'claimed', 'device_id', dev.id, 'organization_id', dev.organization_id,
    'pod_id', dev.pairing_pod_id, 'auth_user_id', enrollment.auth_user_id);
end;
$$;
revoke all on function public.begin_device_pairing(text, uuid) from public, anon, authenticated;
grant execute on function public.begin_device_pairing(text, uuid) to service_role;

create function public.release_device_pairing(p_device_id uuid, p_claim_id uuid)
returns void language sql security definer set search_path = pg_catalog, pairing_private as $$
  update pairing_private.enrollments set claim_id = null, claim_expires_at = null
    where device_id = p_device_id and claim_id = p_claim_id and consumed_at is null;
$$;
revoke all on function public.release_device_pairing(uuid, uuid) from public, anon, authenticated;
grant execute on function public.release_device_pairing(uuid, uuid) to service_role;

create function public.finish_device_pairing(p_device_id uuid, p_claim_id uuid, p_token_hash text, p_serial text, p_firmware text, p_model text)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public, pairing_private as $$
declare enrollment pairing_private.enrollments%rowtype; dev public.pod_devices%rowtype; stamp timestamptz := clock_timestamp();
begin
  select * into dev from public.pod_devices where id = p_device_id;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  select * into enrollment from pairing_private.enrollments where device_id = p_device_id;
  perform pg_advisory_xact_lock(hashtextextended('pair:' || dev.organization_id || ':' || coalesce(dev.pairing_pod_id::text, enrollment.replaces_device_id::text, dev.id::text), 0));
  select * into enrollment from pairing_private.enrollments where device_id = p_device_id for update;
  if not found or p_claim_id is null or enrollment.claim_id is null or enrollment.claim_id is distinct from p_claim_id or enrollment.consumed_at is not null then
    return jsonb_build_object('status', 'used');
  end if;
  stamp := clock_timestamp();
  if enrollment.expires_at <= stamp then return jsonb_build_object('status', 'expired'); end if;
  if enrollment.claim_expires_at is null or enrollment.claim_expires_at <= stamp then return jsonb_build_object('status', 'busy'); end if;
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then raise exception 'Invalid device token hash'; end if;
  select * into dev from public.pod_devices where id = p_device_id and paired_at is null and retired_at is null for update;
  if not found then return jsonb_build_object('status', 'used'); end if;
  -- Only a successful replacement revokes the previous headset on this pod.
  if dev.pairing_pod_id is not null then
    perform 1 from public.pods where id = dev.pairing_pod_id and organization_id = dev.organization_id for update;
    if not found then return jsonb_build_object('status', 'invalid'); end if;
  end if;
  -- Preserve revoked rows and their command/telemetry history as audit records.
  -- The same rule covers explicitly re-paired spare (unassigned) headsets.
  update public.pod_devices set pod_id = null, device_token_hash = null, realtime_enabled = false,
    status = 'retired', retired_at = stamp, replaced_by_device_id = dev.id
    where organization_id = dev.organization_id and id <> dev.id and retired_at is null
      and (pod_id = dev.pairing_pod_id or id = enrollment.replaces_device_id);
  update public.pod_devices set pod_id = dev.pairing_pod_id, pairing_pod_id = null, device_token_hash = p_token_hash,
    pair_code = null, pair_code_expires_at = null, paired_at = stamp, serial = left(p_serial, 200), firmware_version = left(p_firmware, 100),
    model = coalesce(nullif(left(p_model, 80), ''), model), auth_user_id = enrollment.auth_user_id,
    realtime_topic = 'pods:' || organization_id, realtime_enabled = true, last_seen_at = stamp, status = 'online'
    where id = dev.id and paired_at is null;
  update pairing_private.enrollments set consumed_at = stamp, claim_expires_at = null where device_id = dev.id;
  return jsonb_build_object('status', 'paired', 'device_id', dev.id, 'organization_id', dev.organization_id, 'pod_id', dev.pairing_pod_id);
end;
$$;
revoke all on function public.finish_device_pairing(uuid, uuid, text, text, text, text) from public, anon, authenticated;
grant execute on function public.finish_device_pairing(uuid, uuid, text, text, text, text) to service_role;
