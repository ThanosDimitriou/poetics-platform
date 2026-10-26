-- Production data reconciliation gates for the October 2026 migrations.
--
-- READ ONLY. Every statement in this file is a plain SELECT. Nothing here
-- creates, alters, deletes or repairs data. Run it against staging/production
-- only inside a read-only transaction, for example:
--
--   psql "$POSTGRES_AUDIT_URL" -X -v ON_ERROR_STOP=1 \
--     -c 'set default_transaction_read_only = on' -f supabase/tests/reconciliation-audit.sql
--
-- or through the structured runner, which enforces the same guard:
--
--   node scripts/production_rollout_audit.mjs --db-url "$POSTGRES_AUDIT_URL"
--
-- Each check is introduced by a `-- @check <name>` marker. The runner splits the
-- file on those markers and executes one statement per check. Every check returns
-- zero rows when the database is ready for promotion; each returned row is one
-- anomaly that an operator must reconcile first. Guest names and e-mail addresses
-- are intentionally not selected.
--
-- `-- @requires schema.table[.column]` lines declare relations that a check needs.
-- Against a database where the October migrations are not applied yet, the runner
-- reports such checks as skipped (with the missing relation) instead of failing
-- the whole read-only transaction.
--
-- Background (see docs/production-readiness.md, "Host verification blockers"):
--   * 20261013043626 added composite (id, organization_id) tenant foreign keys and
--     organization_required checks as NOT VALID. They enforce new writes only;
--     historical rows may still reference a parent owned by another tenant.
--   * 20261013041627 added timeslot_events.time_zone with no default. Public
--     bookings are disabled for events without an explicit IANA venue zone.
--   * 20261013041627 added booking_payment_intents. Pending Stripe checkouts must
--     be drained/reconciled before the immutable payment binding is deployed.

-- @check cross_tenant_fk_anomalies
-- @requires public.pods
-- @requires public.pod_devices
-- @requires public.pod_device_commands
-- @requires public.timeslot_events
-- @requires public.event_experiences
-- @requires public.event_pods
-- @requires public.customer_bookings
-- @requires public.timeslot_reservations
-- @requires public.setup_requests
-- One row per child record whose tenant ownership cannot be validated:
--   child_organization_null       the child row has no organization_id
--   parent_missing                the referenced parent row does not exist
--   parent_organization_mismatch  the parent belongs to a different organization
with anomalies as (
  select 'pods' as source_table, 'organization_id' as reference_column, 'organizations' as parent_table,
         c.id as source_id, c.organization_id, o.id as parent_id, o.id as parent_organization_id
  from public.pods c left join public.organizations o on o.id = c.organization_id

  union all
  select 'pods', 'staged_experience_id', 'experiences', c.id, c.organization_id, p.id, p.organization_id
  from public.pods c left join public.experiences p on p.id = c.staged_experience_id
  where c.staged_experience_id is not null

  union all
  select 'pod_devices', 'organization_id', 'organizations', c.id, c.organization_id, o.id, o.id
  from public.pod_devices c left join public.organizations o on o.id = c.organization_id

  union all
  select 'pod_devices', 'pod_id', 'pods', c.id, c.organization_id, p.id, p.organization_id
  from public.pod_devices c left join public.pods p on p.id = c.pod_id
  where c.pod_id is not null

  union all
  select 'pod_devices', 'current_experience_id', 'experiences', c.id, c.organization_id, p.id, p.organization_id
  from public.pod_devices c left join public.experiences p on p.id = c.current_experience_id
  where c.current_experience_id is not null

  union all
  select 'pod_device_commands', 'organization_id', 'organizations', c.id, c.organization_id, o.id, o.id
  from public.pod_device_commands c left join public.organizations o on o.id = c.organization_id

  union all
  select 'pod_device_commands', 'device_id', 'pod_devices', c.id, c.organization_id, p.id, p.organization_id
  from public.pod_device_commands c left join public.pod_devices p on p.id = c.device_id

  union all
  select 'timeslot_events', 'organization_id', 'organizations', c.id, c.organization_id, o.id, o.id
  from public.timeslot_events c left join public.organizations o on o.id = c.organization_id

  union all
  select 'event_experiences', 'event_id', 'timeslot_events', c.id, c.organization_id, p.id, p.organization_id
  from public.event_experiences c left join public.timeslot_events p on p.id = c.event_id

  union all
  select 'event_experiences', 'experience_id', 'experiences', c.id, c.organization_id, p.id, p.organization_id
  from public.event_experiences c left join public.experiences p on p.id = c.experience_id

  union all
  select 'event_pods', 'event_id', 'timeslot_events', c.id, c.organization_id, p.id, p.organization_id
  from public.event_pods c left join public.timeslot_events p on p.id = c.event_id

  union all
  select 'event_pods', 'pod_id', 'pods', c.id, c.organization_id, p.id, p.organization_id
  from public.event_pods c left join public.pods p on p.id = c.pod_id

  union all
  select 'customer_bookings', 'event_id', 'timeslot_events', c.id, c.organization_id, p.id, p.organization_id
  from public.customer_bookings c left join public.timeslot_events p on p.id = c.event_id

  union all
  select 'customer_bookings', 'experience_id', 'experiences', c.id, c.organization_id, p.id, p.organization_id
  from public.customer_bookings c left join public.experiences p on p.id = c.experience_id

  union all
  select 'customer_bookings', 'reservation_id', 'timeslot_reservations', c.id, c.organization_id, p.id, p.organization_id
  from public.customer_bookings c left join public.timeslot_reservations p on p.id = c.reservation_id
  where c.reservation_id is not null

  union all
  select 'customer_bookings', 'pod_id', 'pods', c.id, c.organization_id, p.id, p.organization_id
  from public.customer_bookings c left join public.pods p on p.id = c.pod_id
  where c.pod_id is not null

  union all
  select 'timeslot_reservations', 'event_id', 'timeslot_events', c.id, c.organization_id, p.id, p.organization_id
  from public.timeslot_reservations c left join public.timeslot_events p on p.id = c.event_id
  where c.event_id is not null

  union all
  select 'timeslot_reservations', 'organization_id', 'organizations', c.id, c.organization_id, o.id, o.id
  from public.timeslot_reservations c left join public.organizations o on o.id = c.organization_id

  union all
  select 'setup_requests', 'pod_id', 'pods', c.id, c.organization_id, p.id, p.organization_id
  from public.setup_requests c left join public.pods p on p.id = c.pod_id

  union all
  select 'setup_requests', 'organization_id', 'organizations', c.id, c.organization_id, o.id, o.id
  from public.setup_requests c left join public.organizations o on o.id = c.organization_id
)
select source_table, reference_column, parent_table, source_id, organization_id, parent_organization_id,
       case
         when organization_id is null then 'child_organization_null'
         when parent_id is null then 'parent_missing'
         else 'parent_organization_mismatch'
       end as reason
from anomalies
where organization_id is null
   or parent_id is null
   or parent_organization_id is distinct from organization_id
order by source_table, reference_column, source_id;

-- @check missing_venue_timezones
-- @requires public.timeslot_events.time_zone
-- Active or upcoming events whose venue zone is absent or is not an accepted
-- IANA name (mirrors public.validate_event_time_zone). Historical events that
-- already ended are excluded: they can no longer accept public bookings.
select e.id as event_id, e.organization_id, e.name, e.event_date, e.status, e.is_active, e.time_zone,
       case
         when e.time_zone is null then 'time_zone_null'
         when e.time_zone like 'posix/%' or e.time_zone like 'right/%' then 'time_zone_legacy_alias'
         when e.time_zone <> 'UTC' and strpos(e.time_zone, '/') = 0 then 'time_zone_not_iana_region'
         else 'time_zone_unknown'
       end as reason
from public.timeslot_events e
where (e.is_active or e.status in ('active', 'upcoming') or e.event_date >= current_date)
  and (
    e.time_zone is null
    or e.time_zone like 'posix/%' or e.time_zone like 'right/%'
    or (e.time_zone <> 'UTC' and strpos(e.time_zone, '/') = 0)
    or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = e.time_zone)
  )
order by e.event_date, e.id;

-- @check inflight_payment_intents
-- @requires public.booking_payment_intents
-- Pending Stripe checkouts. Each must be verified, expired or refunded before the
-- immutable payment binding is deployed; the deployment must not change their
-- amount, event or booking identity underneath an open Checkout Session.
select p.booking_id, p.organization_id, p.event_id, p.state, p.stripe_session_id, p.amount_cents, p.currency,
       p.created_at, p.expires_at, b.status as booking_status,
       case
         when p.stripe_session_id is null then 'pending_without_stripe_session'
         when p.expires_at <= now() then 'pending_past_expiry'
         else 'pending_inflight'
       end as reason
from public.booking_payment_intents p
left join public.customer_bookings b on b.id = p.booking_id
where p.state = 'pending'
order by p.created_at, p.booking_id;
