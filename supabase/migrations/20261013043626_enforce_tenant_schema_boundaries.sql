-- Forward-only security repair. Historical imported records are not rewritten.
-- NOT VALID checks/FKs enforce new writes without scanning/repairing old rows.

alter table public.profiles enable row level security;

-- Preserve self SELECT/UPDATE policies from 000008. Team reads include ordinary
-- operators, and the platform owner can inspect teams without visible membership.
drop policy if exists "Org admins can read member profiles" on public.profiles;
create policy "Organization members can read team profiles"
on public.profiles for select to authenticated
using (
  public.is_platform_owner(auth.uid())
  or exists (
    select 1 from public.organization_members subject_member
    where subject_member.user_id = profiles.id
      and public.is_org_member(auth.uid(), subject_member.organization_id)
  )
);

-- Public booking endpoints resolve a supplied token with service_role. A public
-- table-listing policy defeats token possession and is not needed by that path.
drop policy if exists "Public can read active booking tokens" on public.booking_tokens;

-- Explicit grants also support fresh Supabase projects without legacy default
-- privileges. RLS is enabled on every table in these lists. Private tables keep
-- service-only grants; do not use GRANT ... ON ALL TABLES IN SCHEMA public.
revoke all on table public.organizations, public.profiles, public.organization_members,
  public.pods, public.pod_devices, public.pod_device_telemetry, public.pod_device_commands,
  public.app_settings, public.setup_requests, public.experiences, public.timeslot_events,
  public.event_experiences, public.event_pods, public.booking_tokens,
  public.timeslot_reservations, public.timeslot_assignments, public.timeslot_blocked_slots,
  public.customer_bookings, public.pending_invitations, public.platform_admins,
  public.access_requests, public.email_send_log, public.email_send_state,
  public.suppressed_emails, public.email_unsubscribe_tokens,
  public.booking_payment_intents, public.booking_request_keys from public, anon, authenticated;

grant usage on schema public to anon, authenticated, service_role;
grant select on public.organizations, public.profiles, public.organization_members,
  public.pods, public.pod_devices, public.pod_device_telemetry, public.pod_device_commands,
  public.app_settings, public.setup_requests, public.experiences, public.timeslot_events,
  public.event_experiences, public.event_pods, public.booking_tokens,
  public.timeslot_reservations, public.timeslot_assignments, public.timeslot_blocked_slots,
  public.customer_bookings, public.pending_invitations, public.platform_admins,
  public.access_requests to authenticated;
grant insert, update, delete on public.organizations, public.organization_members,
  public.pods, public.pod_devices, public.experiences, public.timeslot_events,
  public.event_experiences, public.event_pods, public.booking_tokens,
  public.timeslot_reservations, public.timeslot_assignments, public.timeslot_blocked_slots,
  public.customer_bookings, public.pending_invitations to authenticated;
grant update on public.profiles to authenticated;
grant insert on public.pod_device_commands to authenticated;
grant insert, update on public.setup_requests to authenticated;
grant insert, update on public.access_requests to authenticated;
grant insert on public.access_requests to anon;
grant select, insert, update, delete on public.organizations, public.profiles,
  public.organization_members, public.pods, public.pod_devices,
  public.pod_device_telemetry, public.pod_device_commands, public.app_settings,
  public.setup_requests, public.experiences, public.timeslot_events,
  public.event_experiences, public.event_pods, public.booking_tokens,
  public.timeslot_reservations, public.timeslot_assignments, public.timeslot_blocked_slots,
  public.customer_bookings, public.pending_invitations, public.platform_admins,
  public.access_requests, public.email_send_log, public.email_send_state,
  public.suppressed_emails, public.email_unsubscribe_tokens,
  public.booking_payment_intents, public.booking_request_keys to service_role;

-- Composite references alone allow NULL components (MATCH SIMPLE). Require an
-- owner for every tenant row, including writes by platform_owner/service_role.
do $$
declare t text;
begin
  foreach t in array array[
    'experiences', 'timeslot_events', 'event_experiences', 'event_pods',
    'booking_tokens', 'timeslot_reservations', 'timeslot_assignments',
    'timeslot_blocked_slots', 'customer_bookings'
  ] loop
    execute format('alter table public.%I add constraint %I check (organization_id is not null) not valid',
      t, t || '_organization_required');
  end loop;
end;
$$;

-- id is already unique, so these indexes introduce no historical duplicate
-- cleanup. Referenced keys also stop a privileged parent ownership change from
-- silently turning existing child references into cross-tenant relationships.
do $$
declare t text;
begin
  foreach t in array array['pods', 'pod_devices', 'experiences', 'timeslot_events', 'timeslot_reservations', 'customer_bookings'] loop
    execute format('create unique index %I on public.%I (id, organization_id)',
      t || '_id_organization_key', t);
  end loop;
end;
$$;
create unique index timeslot_reservations_id_event_organization_key
  on public.timeslot_reservations (id, event_id, organization_id);
create unique index customer_bookings_id_event_organization_key
  on public.customer_bookings (id, event_id, organization_id);

-- Retain existing delete semantics. SET NULL only clears the optional reference,
-- never organization_id. Native FK enforcement covers both INSERT and UPDATE,
-- bypass-RLS callers, and concurrent parent-key changes.
do $$
declare relation record;
begin
  for relation in select * from (values
    ('pods', 'staged_experience_id', 'experiences', 'set null (staged_experience_id)'),
    ('pod_devices', 'pod_id', 'pods', 'set null (pod_id)'),
    ('pod_devices', 'current_experience_id', 'experiences', 'set null (current_experience_id)'),
    ('pod_device_telemetry', 'device_id', 'pod_devices', 'cascade'),
    ('pod_device_telemetry', 'pod_id', 'pods', 'set null (pod_id)'),
    ('pod_device_telemetry', 'current_experience_id', 'experiences', 'set null (current_experience_id)'),
    ('pod_device_commands', 'device_id', 'pod_devices', 'cascade'),
    ('setup_requests', 'pod_id', 'pods', 'cascade'),
    ('event_experiences', 'event_id', 'timeslot_events', 'cascade'),
    ('event_experiences', 'experience_id', 'experiences', 'cascade'),
    ('event_pods', 'event_id', 'timeslot_events', 'cascade'),
    ('event_pods', 'pod_id', 'pods', 'cascade'),
    ('booking_tokens', 'event_id', 'timeslot_events', 'cascade'),
    ('timeslot_reservations', 'event_id', 'timeslot_events', 'cascade'),
    ('timeslot_assignments', 'event_id', 'timeslot_events', 'cascade'),
    ('timeslot_assignments', 'pod_id', 'pods', 'cascade'),
    ('timeslot_blocked_slots', 'event_id', 'timeslot_events', 'cascade'),
    ('timeslot_blocked_slots', 'pod_id', 'pods', 'cascade'),
    ('customer_bookings', 'event_id', 'timeslot_events', 'cascade'),
    ('customer_bookings', 'experience_id', 'experiences', 'restrict'),
    ('customer_bookings', 'pod_id', 'pods', 'set null (pod_id)'),
    ('booking_payment_intents', 'event_id', 'timeslot_events', 'no action'),
    ('booking_request_keys', 'booking_id', 'customer_bookings', 'cascade')
  ) as refs(child_table, child_column, parent_table, delete_action)
  loop
    execute format('alter table public.%I add constraint %I foreign key (%I, organization_id) references public.%I (id, organization_id) on delete %s not valid',
      relation.child_table, relation.child_table || '_' || relation.child_column || '_tenant_fk',
      relation.child_column, relation.parent_table, relation.delete_action);
  end loop;
end;
$$;

alter table public.timeslot_assignments add constraint assignments_reservation_event_tenant_fk
  foreign key (reservation_id, event_id, organization_id)
  references public.timeslot_reservations (id, event_id, organization_id) on delete cascade not valid;
alter table public.customer_bookings add constraint bookings_reservation_event_tenant_fk
  foreign key (reservation_id, event_id, organization_id)
  references public.timeslot_reservations (id, event_id, organization_id)
  on delete set null (reservation_id) not valid;
alter table public.booking_payment_intents add constraint payments_booking_event_tenant_fk
  foreign key (booking_id, event_id, organization_id)
  references public.customer_bookings (id, event_id, organization_id) on delete cascade not valid;

-- pg_cron registered this job as the migration owner. Only that internal owner
-- needs EXECUTE; neither a client JWT nor service_role is the scheduling path.
-- The existing body schema-qualifies every Vault/net object; resolve unqualified
-- built-in functions through pg_catalog, without a writable public search path.
revoke all on function public.trigger_process_email_queue() from public, anon, authenticated, service_role;
alter function public.trigger_process_email_queue() set search_path = pg_catalog;
