# Fable 5.1 Max audit — Round 1 (read-only)

Date: 2026-10-13. Worktree observed 07:00–07:45 EEST on `main` at `f459922` plus ~140
uncommitted paths that changed continuously during the review (second migration,
BookingPage idempotency, `config.toml`, heartbeat/ack handlers, event time-zone UI).
Method: direct code reading with `path:line` evidence; no network probes, no
production access, no git changes, no test execution. Every finding below was
re-verified against the file state at 07:39–07:45; items repaired during the window
are moved to §5 and not counted. Round 2 will run on a quiescent tree after the gate.

## 1. Verdict

**Not production ready.** Six concrete code blockers remain in the current tree (§2);
none of them are inside the four active repair streams. Independently of code, two
required verification classes have **not executed** on this machine and must not be
recorded as passed: the real-browser Playwright suite (Chromium aborts on Mach
registration; dedicated-CDP `newPage` fails) and the native PostgreSQL contention
tests (`psql` unavailable; Colima fails with unknown uid 501). PGlite (26 SQL) and
Deno handler (36) passes were reported by the backend/schema agents and are not
independently reproduced here. See §7.

## 2. Residual blocking findings (unchanged in current tree)

### B1 — Headsets execute Realtime `command` broadcasts without any durable check; any org member or any paired device can control every headset in the org

Evidence (unchanged files)
- `apps/headset-android/app/src/main/kotlin/com/poetics/player/realtime/RealtimeManager.kt:339-362`
  executes `commandFlow(devId)` items directly via `commandExecutor.executeAndAck`;
  the only filter is `deviceId` (`.../realtime/RealtimeChannelProvider.kt:176-179`).
  No lookup of `pod_device_commands`; the later ack simply 404s
  (`supabase/functions/device-ack-command/handler.ts:11-31` keeps CAS semantics but
  cannot undo execution).
- Channel INSERT policy admits every org member **and** every device JWT:
  `supabase/migrations/000004_realtime_private_channel.sql:18-28`. Not touched by
  `20261013043626_enforce_tenant_schema_boundaries.sql`.
- Durable inserts are admin-or-above only (`000007_dashboard_owned_ops.sql:128-133`),
  so the broadcast path is a strictly weaker control than the DB path it mirrors.
  Payload shape is public: `apps/dashboard/src/hooks/usePodLiveChannel.ts:404-408`.
  Device ids are member-readable (`000003_device_tables.sql:81-86`) and present in
  presence state (`RealtimeManager.kt:372-384`).

Reproduction: a `station_manager` JWT joins `pods:{org}` and sends
`{event:'command', payload:{id:<uuid>, device_id:<X>, command:'reboot'}}`. Headset X
reboots. Same primitive from a rogue device identity (B2) controls all headsets and
reads guest names in `launch` payloads.

Remediation: headset treats broadcast as a hint and executes only commands it can
read back (heartbeat drain or authenticated fetch by id); restrict
`realtime.messages` INSERT so devices may publish only `telemetry`/presence and
dashboards only when `is_org_admin_or_above`. Tests: Kotlin `RealtimeManagerTest`
(unknown broadcast id not executed; same id via heartbeat executed once); SQL policy
tests for member/device INSERT of `command` events being rejected.

### B2 — Pair codes: 6 digits, unauthenticated, never expire, no attempt limiting

Evidence (unchanged): `supabase/functions/pair-device/index.ts:83,92-96,109-114`;
no expiry column (`000003_device_tables.sql:5`; not added by `20261013043626`);
client-generated code with no TTL (`apps/dashboard/src/components/DevicesPage.tsx:240-264`);
a code unpaired since 2026-05-30 exists in imported production data
(`20260618165348_import_poetics_org_data.sql:104`). Success yields a device token plus
an org-scoped Supabase session (`pair-device/index.ts:116-145`) that satisfies both
realtime policies (`000004:14,27`). Also a double-pair race at `:109-163`.

Remediation: server-generated ≥8-char code with `pair_code_expires_at` ≤15 min,
attempt throttling, conditional claim (`.is('paired_at', null)`). Tests: Deno handler
tests for expiry (410), throttle (429), and single-winner concurrency.

### B3 — Booking-code contract broken across backend, email, scanner and offline cache

Evidence (all unchanged at 07:40): RPC still issues `BK`+32 hex
(`20261013041627_atomic_booking_allocation.sql:320`; committed `book-slot` HEAD line 93
already issued `BK`+8). Email promises a 6-digit code
(`supabase/functions/send-booking-confirmation/index.ts:128,249`). Scanner accepts only
`\d{6}` (`apps/dashboard/src/components/QrScannerDialog.tsx:33-41,189-191,277-281`;
copy at `MobileStationLayout.tsx:254`). Offline cache drops every non-6-digit code
(`apps/dashboard/src/lib/offlineSync.ts:65`; `offlineQueue.ts:33`). Server would
accept the long code (`checkin-booking/handler.ts:46`), so the UI is the limiter.

Impact: no manual check-in (online or offline) for any booking created by this
codebase; offline check-in covers only legacy imported 6-digit bookings; staff are
told to expect digits that do not exist.

Remediation: one documented format; align RPC, email, scanner regex/`maxLength`,
`pinSchema`, `refreshOfflinePins`. Note the global unique index
`customer_bookings_booking_code_key` (`000008:290`) if moving to short numeric codes.
Tests: scanner test using a code produced by the RPC; `offlineSync` test that a fresh
allocation is cached; Deno test on `booking_result.booking_code` format.

### B5 — Scheduling writes delete first, then insert, and ignore insert failure

Evidence (file unmodified): `apps/dashboard/src/hooks/useTimeslots.ts:249-267`
(`setTimeslotAssignment`: insert error → `console.error`, no restore, no refetch);
`:328-337` (`moveAssignment`: delete+insert in `Promise.all`, results unchecked);
`:295-300` (`unblockSlot` by `pod_id`+`timeslot` only, no `event_id`). The new
capacity trigger converts previous silent double-booking into silent **loss** of the
guest's assignment (`20261013041627…sql:148-162`).

Remediation: single RPC or insert-then-delete with rollback; surface `23505`; add
`event_id` to unblock. Tests: hook test with insert rejecting `23505` → original
assignment preserved and error shown.

### B7 — Org `admin` can self-promote to `super_admin` or delete the owner

Evidence (unchanged; not in the in-progress schema migration as of 07:38):
`000008_dashboard_parity_tables.sql:402-422` (members INSERT/UPDATE/DELETE on
`is_org_admin_or_above` with no role/target constraint) and `:435-440` (invitations).
Reproduction: `PATCH /rest/v1/organization_members?user_id=eq.<self>` with
`{"role":"super_admin"}`. Remediation: trigger enforcing no self-role change, no grant
above actor's role, no deletion of last `super_admin` (or route through an Edge
Function). Tests: SQL policy/trigger tests for the three cases.

### B8 — One HTTP 401 wipes headset credentials (fleet-wide forced re-pair on any gateway/auth hiccup)

Evidence (unchanged): `apps/headset-android/.../service/HeartbeatService.kt:441-445`
(`secureStorage.clearAll()` on first `AuthException`), mapping
`.../network/ApiService.kt:116-118,140-142`. The deploy-config half of this risk was
closed during the window (`supabase/config.toml:59-66` now declares `verify_jwt =
false` for `pair-device`, `device-heartbeat`, `device-ack-command`), but any transient
401 (key rotation, gateway incident, misdeploy) still unpairs every headset within one
heartbeat, and recovery is physical. Remediation: require N consecutive 401s or a
signed revocation body before wiping; keep polling with backoff otherwise. Test:
Kotlin heartbeat test — one 401 keeps storage; three consecutive clear it.

## 3. Medium residuals

M2 — Control actions dispatch the device command before checking whether pod-state
persistence can succeed: `usePods.updatePod` forces the offline queue whenever any
entry exists for that pod, even online (`apps/dashboard/src/hooks/usePods.ts:118`),
but the strict queue schema excludes playback fields (`lib/offlineQueue.ts:7-14`), so
`enqueueOfflineMutation` throws **after** `enqueueDeviceCommandForPod` already
inserted and broadcast (`hooks/usePodControlActions.ts:19-46`). Automation hooks do
not consult the queue (`hooks/useAutomaticPodUpdates.ts:21-23`) and each 15 s retry
fires the destructive toast at `usePods.ts:124`. Fix: check pending entries before any
command insert; make `isBlocked` queue-aware. Test: online pod with one queued `notes`
edit → launch refused before insert; no repeated toasts over 60 s of fake timers.

M3 — Offline detection is `navigator.onLine` only (`usePods.ts:118`,
`useSetupRequests.ts:141`, `QrScannerDialog.tsx:93`, `lib/deviceCommands.ts:10`).
LAN-up/WAN-down reports online; failed writes are not queued (`usePods.ts:155-160`).
`docs/production-readiness.md` should not describe this as venue-grade until network
rejections are treated as queueable. Test: fetch rejects while `onLine === true` →
mutation queued.

M4 — Device "online" depends on a sweep whose cron settings are a TODO
(`000006_cron_sweeps.sql:1-24`, `app.settings.*` never set; `000014` migrated only the
email job to Vault). `hooks/usePodDevices.ts:239` treats `device.status === 'online'`
as live regardless of age. Verify the job in staging or drop the `status` term.

M5 — Command outcomes (`ack`/`failed`/`expired`, `error`) are never read by the
dashboard (only comments reference the table outside `deviceCommands.ts:97`). A launch
the headset rejects ("Video not found") leaves the pod "launched" until auto-clear.

M6 — Release companion imports pairing credentials from shared storage and an exported
activity: `apps/headset-android/.../ui/MainActivity.kt:312` gates only on
`LOCAL_SMOKE`; `session_json` intent extra at `:343-365`; `exported="true"`
(`AndroidManifest.xml:55-57`). Gate behind a provisioning build or device-owner check.

M7 — Command TTL 45 s (`lib/deviceCommands.ts:106`) vs heartbeat backoff to 30 s
(`Constants.kt:26`) and no polling while non-interactive (`HeartbeatService.kt:302-335`):
commands to sleeping headsets expire silently (compounds M5).

M9 — Operational gate for the booking release: `timeslot_events.time_zone` stays NULL
for every existing event (nullable, no default, no backfill — `20261013041627…sql:6`),
and allocation raises `23514` on NULL (`:39,284`). The dashboard can now set it
(`hooks/useEvents.ts:164-172,378-380`, `EventTimeZoneField.tsx`), so this is no longer
a code gap, but public booking is dead per event until an operator configures it.
Staging plan must include the backfill decision and a public-page message.

## 4. Low / hygiene

- L1 Id-only mutations relying on RLS alone (`useTimeslots.ts:225-240,271-273`,
  `useEvents.ts:182-197`, `useExperiences.ts:90-109`).
- L3 Health popover shows raw UUIDs and labels transient "Session changed" as "Needs
  review" (`RealtimeHealthIndicator.tsx:65,264-267`; `offlineSync.ts:32`).
- L4 `device-heartbeat` stores arbitrary `playback_state` strings.
- L5 `000014_cron_vault.sql:57-60` fires every 5 s with a hardcoded production URL.
- L6 `supabase/tests/package.json` uses `deno test --cached-only` without a cache step
  in `supabase-ci.yml`; works only while imports stay local.
- L7 `device-presence-sweep` is not in `config.toml`; it authenticates with the
  service-role JWT so gateway verification passes, but document it.

## 5. Verified sound, or repaired during the window (not counted)

- Tenant predicates with hidden platform-owner semantics (`000012`); reports fetch
  with explicit `organization_id` (`hooks/reports/fetchReportData.ts:42-79`);
  `checkin-booking` proves membership before reading guest data (`handler.ts:96-167`);
  `platform-delete-org`/`approve-access-request` gate on `platform_admins`;
  `send-booking-confirmation` is service-role only.
- Offline queue: scoped keys, FIFO stop-on-failure, Web-Lock flush, RLS-visible
  `.select('id').single()` replay (`offlineSync.ts:38-44`), PIN cache cleared on
  sign-out/user switch (`useOfflineScope.tsx:54-61`, `useAuth.ts:258,333`),
  stale-request guard (`useAuth.ts:67-69`). Live realtime tests are loopback-only
  (`src/test/helpers/local-realtime-config.ts`).
- Repaired mid-window: command target tenancy (composite FK
  `20261013043626…sql:112` + heartbeat org filter
  `device-heartbeat/pending-commands.ts:23-24`); public availability now uses
  `booking_event_slot_times` (`get-availability/index.ts:32`); device endpoints
  declared `verify_jwt = false` (`config.toml:59-66`); public anon
  `booking_tokens` policy dropped and explicit grants (`20261013043626…sql:22-64`);
  automation no longer fabricates `launch_state='launched'`
  (`useAutoExperienceAssign.ts:88`); persistent hashed idempotency keys
  (`lib/bookingAttempt.ts`, `BookingPage.tsx:437,469`); ack CAS terminal state.

## 6. Work in progress — residuals observed

| Stream | Residual to carry into round 2 |
| --- | --- |
| Schema repair (`20261013043626…`, in progress) | Does not yet cover B7 (member role escalation) or B1's `realtime.messages` policy; `NOT VALID` constraints leave historical cross-tenant/null-org rows unaudited — an operator data audit is a release input. |
| Booking/Stripe backend | B3 (code format), M9 (per-event zone configuration), B5 interaction with the capacity trigger. |
| Event time-zone UI | Verify `MultiDayEventDialog`/series paths persist the zone and that duplicates copy it (`useEvents.ts:245,259` sets `null` on one path). |
| Android / Quest | B8, M6, M7 untouched; projection-format fix ongoing. Hardware evidence proves protocol/decoder execution against a mock, not Realtime auth refresh or visual quality. |
| E2E browser suite | Implementation exists (`scripts/run_e2e_suite.py`, 8 cases) but **did not execute** here (Chromium Mach-registration abort; CDP `newPage` failure). Status: not run. |
| Automatic `updatePod` rejections | Contained, but M2 remains. |

## 7. What the current checks prove — and do not

| Check | Status here | Proves | Does not prove |
| --- | --- | --- | --- |
| Dashboard vitest (hermetic mocks) | reported green | Hook/queue orchestration, UI states, scope isolation in JS | RLS, PostgREST `.single()` semantics, Realtime auth, gateway config, cross-component contracts (B3) |
| Deno handler tests (36) | reported green by backend agent | Handler branching over structural DB stubs | SQL correctness, locks, triggers |
| PGlite SQL tests (26) | reported green by schema/backend agents; not reproduced | RPC/trigger/RLS behaviour on a single connection | Real contention, production data shape (legacy codes, null orgs), migration order on the linked project |
| Native PostgreSQL contention (`booking-races.py`) | **not run** (no `psql`; Colima uid 501) | — | — |
| Playwright real-app suite | **not run** (browser abort) | — | — |
| Android JVM 146 + isolated hardware runs | reported green by Android agent | Command dedupe, heartbeat fallback, playback/recovery/lifecycle on device | Realtime auth refresh, 401 policy (B8), credential import surface (M6), stereo/visual quality |
| `scripts/quality_gate.sh` | not run during audit (tree in flux) | Conflicts, lint, typecheck, unit, bundle | Edge/SQL tests, Android (opt-in), staging |
| Nowhere | — | — | `realtime.messages` policy tests, pair-device handler tests, production RLS parity (manual production patches recorded in `docs/PROJECT_STATE.md:86`), staging book→pay→check-in |

## 8. Exit criteria for round 2

1. B1, B2, B7, B8 closed with the listed Kotlin/Deno/SQL tests, plus a CI job that
   applies all migrations to fresh PostgreSQL and runs RLS and `realtime.messages`
   policy tests.
2. B3 resolved with one format across RPC, email, scanner, offline cache.
3. B5 fixed with failure-path tests for `useTimeslots` mutations.
4. M2/M3 fixed (they sit on the offline path presented as complete); M4–M7, M9
   triaged with owners and staging evidence.
5. Browser suite and native PostgreSQL contention tests executed in CI (or on a
   machine where they can run) with artifacts attached; no "passed" label without
   execution output.
6. Round-2 review on a quiescent tree with `pnpm verify:release`, Android gate, and
   staging book→pay→verify→check-in evidence.
