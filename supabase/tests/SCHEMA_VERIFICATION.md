# Hermetic schema and tenant-isolation verification

## Run and current result

```sh
npm --prefix supabase/tests ci
npm --prefix supabase/tests run test:schema
```

The dependency installation requires a package registry/cache; test execution is
offline. The test package pins `@electric-sql/pglite` to `0.5.9`.

**After round-2 C2/C5 remediation, 2026-10-13: 117 schema tests passed, zero
failures, zero skipped/TODO; exit code 0.** This retains the 103-test baseline
(95 B1/B7/schema tests plus 8 configured-cron tests) and adds 14 settings/publication
regressions. Conflict-marker scanning and `git diff --check` exited 0.

The focused C2/C5 tests were run before implementing the new migration: **2 passed,
12 failed**. Admin/owner upserts failed with SQLSTATE `42501`; catalog results omitted
all five operational tables. The same tests now pass after the forward migration.

**Preserved before-fix evidence:** the initial run had **46 tests, 33 passed,
13 failed, zero skipped/TODO; exit code 1**. The original security assertions
remain in the suite and now pass; they were not rewritten to approve vulnerable
behavior. See the historical findings below.

The parent platform review owns the root quality gate; this focused task did not
run it. Existing baseline migrations, Edge Functions and booking test files were
not edited. This schema work created three forward migrations using the offline-cached CLI:

- `20261013043626_enforce_tenant_schema_boundaries.sql`
- `20261013044439_enforce_role_and_realtime_authority.sql`
- `20261013054622_restore_settings_writes_and_operational_publication.sql`

The earlier tenant-boundary stage passed 69/69. The B1/B7 stage retains those 69
cases and adds 26 tests in `schema-authority.test.mjs`. Expectations were aligned
with the independently authored secure-pairing and atomic-scheduling migrations:
device client updates now test the allowed `pod_id` column, denied writes may fail
at grants before RLS, and reservation/assignment mutation requires an admin.

## What actually runs

`schema-harness.mjs` creates an ephemeral PostgreSQL WASM database and executes
the actual migration files, in filename order. The current inventory is **26
schema migrations out of 29 files**, including core tables, all dashboard/device
policies, virtual platform-owner helpers, email tables/RPC grants, storage policies,
invitation normalization, publication membership, and the new atomic booking
migration, both schema-authority repairs, and the independently authored
`20261013044529_secure_device_pairing.sql` and
`20261013044622_atomic_dashboard_scheduling.sql`, the configured-cron migration
`20261013045458_configured_vault_cron_wrappers.sql`, and the C2/C5 forward repair.
Independently authored migrations are allowlisted without editing their contents.
This exercises substantially more than extracting selected table DDL.

The runner fails before reading an unreviewed migration. Review future migrations
and add safe schema migrations to `reviewedSchemaMigrations`; classify production
imports separately rather than automatically executing them.

These historical production-data migrations are excluded **in their entirety**,
without reading their contents into the runner:

| Migration | Exclusion |
| --- | --- |
| `20260618165348_import_poetics_org_data.sql` | Production organization/guest import |
| `20260618170310_add_beyond_expo_event_pods.sql` | Production event/pod data repair |
| `20260618171820_restore_day2_beyond_expo.sql` | Production guest restore/delete |

All fixtures are synthetic UUIDs, labels and `example.test` addresses. Two tenants
have distinct pods, devices, commands, scheduling rows and bookings. Fixture event
dates are database `current_date + 7` with explicit `UTC`, so public booking smoke
tests stay future-dated without faking the clock or accepting missing venue zones.

### Explicit environment adaptations

Six exact, checked extension-installation statements/blocks are omitted:

- `pgcrypto` installation in `000001` and `000008`; PostgreSQL built-in
  `gen_random_uuid` and `sha256` execute normally.
- `pg_cron` installation in `000006` and its installation block in `000013`.
- `pg_net` and `pgmq` installation in `000013`.

The rest of each migration executes unchanged. The bootstrap supplies:

- Non-superuser/non-BYPASSRLS `anon` and `authenticated` roles, and a
  non-superuser `service_role` with BYPASSRLS.
- Synthetic `auth.users`/`auth.identities` and `auth.uid()`/`auth.jwt()`/`auth.role()`
  backed by transaction-local claims.
- Minimal `storage` and `realtime` tables/helper signatures, with real PostgreSQL
  RLS and an actual publication catalog. Realtime probes model `extension`
  (`broadcast`/`presence`), with optional event/payload fields deliberately absent
  in several authorization tests.
- A scheduler stub that stores job definitions **without executing them**.
- Queue signatures sufficient to compile actual SQL wrappers. Queue operations
  raise an explicit unsupported-runtime error if called.
- A synthetic Vault table/view/helper implementation containing only the migration's
  placeholder; it does not model encryption or real secrets.
- A `net.http_post` function that always raises. No migration or test can make an
  HTTP request through this stub, including the hardcoded cron endpoint.

The primary run models legacy Supabase CRUD/sequence default grants **before**
migrations execute. It does not re-grant tables afterward: real payment-table
revocations and RPC permissions remain effective. A separate fresh database has
no legacy default grants and tests clean-deployment compatibility.

Every role probe uses a transaction, `SET LOCAL ROLE`, transaction-local synthetic
claims, and unconditional rollback. Expected SQL errors use savepoints. A failing
write regression therefore cannot pollute the next test.

## Baseline passing evidence (original 33 tests)

- Complete reviewed schema migration chain, text slot-label/requested-by evolution,
  capacity triggers and all 11 parity publication memberships.
- Six identities: an ordinary authenticated non-member, tenant-A `station_manager`,
  tenant-A `admin`, tenant-A `super_admin`, tenant-B `admin`, and `platform_owner`.
  There is no `member` role after migration `000007`; `station_manager` is the
  ordinary tenant operator role.
- Unfiltered SQL reads of **18 dashboard tables** return exactly the authorized
  tenant set. This includes pods, devices, telemetry, commands, settings, setup
  requests, experiences, events, event relations, booking tokens, reservations,
  assignments, blocked slots, customer bookings and invitations.
- Report-input joins, booking counts and ticket-revenue aggregation remain tenant
  scoped, even without an application `organization_id` filter. These queries
  exercise SQL inputs to reports, not the React report renderer/calculation code.
- Platform owner has virtual `super_admin` access to both tenants and can create
  a pod in tenant B with **zero own organization_members rows**.
- Cross-tenant UPDATE/DELETE probes return zero rows; owner-level reads verify
  target pods/devices/events/bookings remain intact. Admin pod/device updates,
  operator command denial, own permitted operational/setup writes and organization reassignment
  checks execute against actual policies.
- Assignment capacity triggers reject duplicate occupied slots and foreign
  pods/reservations while accepting a legitimate admin assignment. The independent
  scheduling migration now restricts assignments/reservations to admins.
- Anonymous operational reads/deletes/selected writes are denied. Profile and
  bearer-token access have separate regressions that now pass after remediation.
- All **seven** new booking RPCs reject `anon`, ordinary authenticated users,
  tenant admin and platform owner; both private booking tables reject those roles.
  Service role retains EXECUTE and completes a real booking on the full schema:
  `booking_slot_instant`, `booking_event_slot_times`, `booking_result`,
  `allocate_customer_booking`, `bind_booking_checkout`, `finalize_booking_payment`,
  `expire_booking_checkout`.
- Private-channel SQL policy probes accept the member's own topic, reject a
  foreign topic, and ignore forged `user_metadata.organization_id`.
- Invitation lowercase CHECK and same-tenant uniqueness survive migration replay.

## Remediation and expanded passing evidence

The forward migration makes these changes:

- Enables `profiles` RLS. Self-read/self-update remain available; team members can
  read same-tenant profiles; the hidden platform owner can read all profiles.
  No user, including platform owner, gains UPDATE rights to another user's profile.
  Unrelated-user email discovery is denied: `TeamManagement` can use its existing
  pending-invitation path when its email lookup returns no visible profile.
- Drops anonymous active-token SELECT policy and revokes client/public table grants
  before explicitly restoring intended operations. Anonymous access requests retain
  INSERT only. Clients cannot access private email/payment tables. Service role gets
  explicit CRUD grants on the named application tables, including fresh deployments.
- Adds nine `organization_id IS NOT NULL` checks and 26 composite foreign keys as
  **NOT VALID**. These enforce new references/changed reference keys without scanning
  or rewriting historical imported rows. Parent `(id, organization_id)` indexes are
  unique because the existing primary key already guarantees `id` uniqueness.
- Protects all seven reproduced relationship paths, plus booking tokens, telemetry,
  staged/current experience pointers, assignment/block parent references and private
  payment/idempotency references. Reservation-backed booking/assignment references
  also bind `event_id`. Privileged changes to referenced parent ownership cannot
  silently make children cross-tenant. Existing CASCADE/RESTRICT/optional-reference
  SET NULL behavior is retained; SET NULL clears the reference, never tenant ownership.
- Revokes `trigger_process_email_queue()` execution from PUBLIC, anon,
  authenticated and service_role. The existing pg_cron job runs as its migration
  owner, which retains internal execution. The definer's search path is `pg_catalog`;
  its Vault/net references are already explicitly schema-qualified.

The expanded suite adds evidence for:

- All six identities' self-profile editing and precise profile visibility.
- Thirteen FK-update probes across anonymous/ordinary/operator/admin/super-admin/
  other-admin/platform-owner and service-role contexts; service-role probes must fail with an actual foreign-key
  violation rather than an RLS/grant failure. One telemetry fixture is removed inside
  a rolled-back probe so a duplicate primary key cannot mask the FK check.
- Null-organization UPDATE/INSERT rejection and forged INSERT rejection with both
  platform-owner and BYPASSRLS service credentials.
- Parent ownership changes, optional-reference deletion behavior, private payment
  ownership, and complete paid finalization/checkout expiry against the full schema.
- Fresh-project legitimate reads/writes, cross-tenant denial, private-table denial,
  anonymous access-request submission, and real service-role booking allocation.
- API-role execution denial and owner execution privilege for the cron wrapper.
- An upgrade fixture deliberately containing a foreign-pod device reference and
  an unowned experience before remediation. Migration succeeds and leaves both
  historical rows intact, constraints remain unvalidated, a valid repair succeeds,
  and a subsequent malformed reference/new unowned row is rejected.

`NOT VALID` is deliberate: pre-existing dirty rows are not certified clean.
Historical null-owned rows must be repaired before updating them because CHECK
constraints apply to updated rows too. Validating historical constraints requires
a separate reviewed reconciliation process; this migration performs no cleanup.

## Fable B7: role hierarchy, invitation claims, and last-owner integrity

`20261013044439_enforce_role_and_realtime_authority.sql` adds write-path guards to
`organization_members` and `pending_invitations`. Actual client paths reviewed:

- `TeamManagement.tsx` directly inserts/upserts members, edits roles, deletes
  members, creates/updates invitations, and resends/revokes invitation links.
- `claim-invitation/index.ts` and `accept-invite/index.ts` authenticate the target
  user, then use a **service-role client** to upsert the invitation's membership
  role and stamp `claimed_at`. Their database requests do not carry the target
  user's JWT as the SQL actor.
- `approve-access-request/index.ts` checks platform-owner authority and creates a
  service-role invitation with `invited_by` pointing to that verified owner.

The guards enforce:

- Tenant admins can manage admin/operator memberships, but cannot grant owner,
  modify/delete an owner row, change their own role, or remove themselves.
  User/organization identifiers on a membership are immutable.
- Privileged invitation rows cannot be created, altered, downgraded, redirected,
  retokened or deleted by an admin. Client-supplied `invited_by` and the new
  `role_authorized_by` attestation are overwritten with the actual authorized issuer.
- Service-role membership INSERT/role changes require an attested, matching-email,
  matching-role, unclaimed and unexpired invitation. The current issuer's authority
  is rechecked; an admin-issued invitation cannot downgrade an existing owner, and
  issuer demotion invalidates outstanding owner invitations. Service role can mark
  a claimed invitation without destroying its attestation.
- Platform approval can create an attested owner invitation for an ownerless org.
  Hidden platform owners do not gain visible membership rows.
- The last **concrete tenant** super-admin cannot be deleted or demoted, even by
  platform-owner or service credentials. Platform owners may bootstrap an ownerless
  org; their global role does not count as a substitute when removing its last
  concrete owner. Deleting the organization itself still permits membership cascade.

Every membership mutation writes the organization row before checking authority
and remaining owners. This is a per-organization serialization lock. The row write
also prevents a waiter using a stale repeatable-read snapshot from silently making
an owner-count decision: a concurrent conflicting transaction must abort/retry.
Tests verify row-version change, sequential owner removal, rollback of bulk owner
deletion, owner bootstrap, and cascade semantics. **PGlite does not prove native
multi-connection contention or deadlock behavior**; that remains a native-CI case.

Historical invitations have `role_authorized_by = NULL` and are not silently
attested. They must be reissued/resaved by an authorized admin/owner before the
existing service claim handlers can grant membership. Both handler paths remain
unchanged; a rejected grant surfaces through their existing failure response.
No historical rows are deleted or automatically promoted during migration.

## Fable B1: actual Realtime authorization boundary

Reviewed current documentation:
[Supabase Realtime Authorization](https://supabase.com/docs/guides/realtime/authorization).
It specifies topic/extension authorization probes at channel join and JWT refresh,
with permissions cached for the connection. RLS is **not evaluated per broadcast**.
An `event = 'telemetry'` predicate cannot safely distinguish device telemetry from
commands on the same topic; probe event/payload fields are not a reliable boundary.

The new policies therefore use `extension`, identity and the exact topic:

| Caller on authorized `pods:{organization_id}` | Receive Broadcast/Presence | Send Presence | Send Broadcast |
| --- | --- | --- | --- |
| Station manager | Yes | Yes | No |
| Admin / super-admin | Yes | Yes | Yes |
| Hidden platform owner | Yes, across orgs | Yes | Yes |
| Correctly bound device JWT | Yes, own org only | Yes | **No**, including telemetry |
| Ordinary non-member / anon / foreign tenant | No | No | No |

Device authorization requires matching `app_metadata.is_device`, organization ID,
device ID, `auth.uid() = pod_devices.auth_user_id`, non-null `paired_at`, non-null
device token hash, and `realtime_enabled`. This also rejects superseded pairings
where the secure-pairing migration clears the token hash/realtime flag while old
Auth claims still exist. `user_metadata` spoofing, wrong binding, missing claims,
malformed topics and unsupported extensions fail closed.

**Operational consequence:** device telemetry uses the authoritative heartbeat
path. Android should stop or tolerate telemetry Broadcast denial on this shared
topic, especially its initial-connect telemetry send; a denial must not turn a
successful receive/presence join into a connection failure. A dedicated telemetry
topic would be required to permit device Broadcast without granting shared-topic
command Broadcast. Presence remains informational: cached extension authorization
cannot certify every presence payload's claimed device ID.

These policies manage only RLS policies on the managed `realtime.messages` table.
They do not issue `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`, which current hosted
Supabase forbids on that managed table. The older baseline `000004` contains such
an ALTER; replay against managed-schema ownership restrictions is outside this
PGlite bootstrap's proof and must be handled in native/local Supabase verification.

Tests execute real PostgreSQL policies for all application roles and bound-device
JWT fixtures, including null event fields, `command` and `telemetry` broadcasts,
presence, reads/joins, invalid bindings and revocation on a fresh SQL probe.
They do **not** prove WebSocket delivery, policy-cache invalidation, public-channel
settings, JWT issuance or per-message event filtering. Existing channel permission
caches can persist until JWT refresh/expiry; the independent headset change must
treat Broadcast as a hint and execute only durable, authorized heartbeat commands.

## Fable round 2 C2/C5: writable settings and operational publication

`20261013054622_restore_settings_writes_and_operational_publication.sql` was created
with `npx --offline supabase migration new restore_settings_writes_and_operational_publication`.
It changes schema permissions/publication metadata only; no legacy settings or
operational data is inserted, updated or deleted.

### C2 — Settings write authority

The migration grants authenticated callers INSERT/UPDATE/DELETE on `app_settings`,
paired with separate admin-or-above policies for each operation. UPDATE checks both
the existing and proposed row's organization. The existing member-read policy and
explicit service grants remain effective. Hidden platform owners use their existing
virtual `super_admin` authority without adding membership rows.

`schema-settings-publication.test.mjs` tests both legacy-default and fresh-explicit
grant environments. It executes real `INSERT ... ON CONFLICT ... DO UPDATE` for
`floor_width`, the actual dashboard key `floor_width_m`, `intro_videos_enabled`, and
JSON-encoded `consent_sections`. It also exercises the UI's SELECT-id/UPDATE-id path,
readback and deletion for admins, super-admins and hidden platform owners. JSON
round-trips include Unicode text. The owner writes both synthetic tenants.

Negative tests establish that station operators retain own-tenant reads but cannot
insert, conflict-upsert, update or delete. Admins in either tenant cannot insert or
upsert into the other tenant, update/delete foreign rows, or move an owned settings
row into the foreign organization. The reassignment fixture uses a unique key so
a uniqueness error cannot mask the UPDATE `WITH CHECK` denial. Ordinary non-members
and anonymous users remain excluded; service-role CRUD also works on a fresh schema.

### C5 — Publication membership

The migration adds missing members to the existing `supabase_realtime` publication:

- `pods`
- `pod_devices`
- `pod_device_telemetry`
- `pod_device_commands`
- `setup_requests`

Catalog checks compare the exact 16 expected public tables: these five plus the
eleven parity tables already added in `000008`. The idempotence test removes two
operational members inside a rollback-only transaction, replays the new migration
twice, checks the resulting publication membership, and verifies settings rows
remain byte-for-byte equivalent in their returned SQL values. Missing publication
infrastructure raises an error instead of silently skipping registration.

This is **real PostgreSQL publication-catalog evidence in PGlite**, using the
bootstrap's publication. It does not start logical replication, a Supabase Realtime
server or a WebSocket client. It does not prove WSS delivery, reconnect behavior,
replication slots, managed service configuration, or deployed publication parity.
The existing Broadcast/Presence authorization tests remain green; this migration
does not alter those policies. Native contention, browser and staging checks remain
pending under the previously documented environment limitations; they were not
retried for this focused repair.

## Historical before-fix regressions (13 failures, now passing)

The following records the original results before the remediation migration.

### 1. Profiles policies are inactive: 3 failures

`000001_core_schema.sql` creates `profiles`; `000008_dashboard_parity_tables.sql`
adds profile policies, but the reviewed chain never enables RLS on that table.

- Catalog query returns `profiles` as the sole unprotected public application table.
- `SET ROLE anon; SELECT id,email FROM profiles` returns all six synthetic users.
- Tenant-A admin UPDATE of tenant-B user's profile returns that foreign user's ID.

The exposure depends on table grants; it is reproduced with legacy Supabase grants,
not asserted to have been observed against a deployed project.

### 2. Anonymous bearer-token enumeration: 1 failure

The `Public can read active booking tokens` policy in `000008` permits a bare
anonymous SELECT to return both tenants' active tokens and organization IDs.
There is no token-possession predicate. Token validation inside the new service-only
booking RPC does not remove this separate enumeration path.

### 3. Tenant ID can disagree with related row ownership: 7 failures

An authenticated tenant-A admin successfully inserts a row labelled tenant A
that references tenant B through each of these paths:

| Own-tenant row | Foreign reference accepted |
| --- | --- |
| `pod_device_commands` | `device_id` |
| `pod_devices` | `pod_id` |
| `event_pods` | `pod_id` |
| `event_experiences` | `experience_id` |
| `timeslot_reservations` | `event_id` |
| `setup_requests` | `pod_id` |
| `customer_bookings` | `event_id` and `experience_id` |

Every failing assertion reports `Expected denial, but statement succeeded`.
Policies check the supplied row's `organization_id`; single-column foreign keys
only establish existence, not tenant ownership. Foreign keys bypass row visibility
for referential integrity, so hiding the referenced row with RLS is insufficient.

The command case has a particularly direct downstream path:
`supabase/functions/device-heartbeat/index.ts` fetches pending commands with
`eq('device_id', device.id)` and status/expiry filters, without matching command
organization to device organization. The SQL regression proves insertion; it
does not call the Edge Function or operate a physical headset.

The new booking assignment/block trigger already protects its own relationships;
that passing defense does not cover these other direct dashboard write paths.

### 4. Privileged email trigger retains PUBLIC execution: 1 failure

`has_function_privilege('anon', 'public.trigger_process_email_queue()', 'EXECUTE')`
returns true. `000014_cron_vault.sql` defines this SECURITY DEFINER function but
does not revoke PUBLIC execution. Its body reads the service key and invokes a
hardcoded HTTP endpoint. This test inspects the actual function ACL and never
invokes the function or sends a request. Vault setter and queue-wrapper grants
are separate functions and do not revoke this function's privilege.

### 5. Clean-project grants are implicit: 1 failure

Without the legacy default-privilege bootstrap, all **36 checked SELECT grant
combinations** (18 dashboard tables × `authenticated`/`service_role`) are missing.
RLS policies do not confer table privileges. This prevents a clean deployment on
projects configured without automatic public-table grants even though DDL applies.

Supabase documents this default change here:
[Data API default grants](https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically).
Existing deployed grants were not queried. Remediation should use deliberate
per-role/table grants, preserving service-only tables and RLS, rather than granting
every public table indiscriminately.

## Boundaries and next verification

This runner proves PostgreSQL schema/RLS/ACL behavior under its documented role
and infrastructure model. It does **not** establish:

- Deployed Supabase Auth, JWT validation, anonymous-sign-in mapping, session expiry,
  PostgREST exposure, dashboard request filtering, or live policy drift.
- Native Supabase extension installation/versions, Vault encryption, PGMQ delivery,
  pg_cron execution, pg_net requests, Storage HTTP authorization or Realtime WSS
  authorization. Managed-schema ownership restrictions are not modeled.
- Production-data migration compatibility: historical imports are intentionally
  excluded, and no production PII was used as fixture data.
- Multi-connection races, advisory-lock contention, deadlock freedom or native
  PostgreSQL connection/isolation behavior; PGlite uses one connection.
- Every possible mutation/column/FK relationship. The seven forged-reference
  regressions are concrete examples, not an exhaustive integrity audit.

Schema remediation and both SQL suites were verified locally. The parent review
owns handler/CI integration and the root quality gate. Native/local Supabase tests
remain necessary for extension and transport/auth fidelity when that environment
is available. In particular, pg_cron owner execution is checked through SQL ACLs
and stored job definitions, not by running the scheduler or sending HTTP requests.
