# Fable 5.1 Max audit — Round 2 (integrated, read-only)

Date: 2026-10-13, 08:19–08:55 EEST. Tree quiescent on `main` at `f459922` plus 198
uncommitted paths (six new migrations through `20261013045458`). Inputs:
`docs/audits/astra-round-1-repairs.md`, `docs/production-readiness.md`,
`docs/quest-verification.md`, the release-gate log
(`…/opencode/round-two-release-gate.log`), and the current code. Round 1 is preserved
unchanged in `fable-round-1.md`.

What I ran myself (hermetic, no network, no repo writes): `npm --prefix supabase/tests
run test:schema` → 103/103 pass; `npm run test:sql` → 51/51 pass (PGlite, full migration
chain). Two targeted PGlite probes against the migrated schema (results quoted in §3).
Everything else below is from reading code.

## 1. Verdict (qualified)

- The six round-1 blockers and M2–M7/M9 are **closed in code** (§2), with real SQL
  policy/trigger tests that I reproduced.
- Two **new concrete code blockers** remain (§3 C1, C2), both introduced by the repair
  wave and both cheap to fix. Three medium code defects (C3–C5) should be fixed before
  staging sign-off; five low items are listed for triage.
- **Not production ready.** Independently of code: native PostgreSQL contention
  tests and the real-browser suite have not executed on this host (circuit-broken; CI
  has the jobs but no green run is on record), and there is no staging evidence for
  Stripe, GoTrue, or Realtime transport. These are gates, not code (§4). This report is
  not a blanket certification; its scope is the code and hermetic tests named here.

## 2. Closure verification of round-1 findings

| # | Status | Evidence verified in code | Residual |
| --- | --- | --- | --- |
| B1 broadcast execution | **Closed** | Firmware treats a broadcast as a wake-up only: `realtime/RealtimeManager.kt:315-325` → `requestCommandPoll()`; conflated/coalesced poll `service/CommandPollSignal.kt:8-27` (≤4 extra polls/s); commands execute only from the authenticated heartbeat (`service/HeartbeatService.kt:404-413`). Devices no longer call `broadcast()` (no caller in `RealtimeManager.kt`). SQL: `20261013044439…sql:181-202` — devices may only publish presence; broadcast INSERT requires non-device JWT **and** `is_org_admin_or_above`; device read/presence requires a bound, paired, `realtime_enabled` row (`:161-172`). Dashboard hint omits payload (`lib/commandHint.ts:2-4`, `hooks/usePodLiveChannel.ts:399-416`). Tests: `schema-authority.test.mjs:238-293`. | **C1** (§3): hint event name collides with fleet firmware. |
| B2 pairing | **Closed** | `20261013044529…sql`: admin-only issuance RPC (`:57-112`), 8 hex chars from UUID v4 random bits, 10-min expiry, hash-only private storage, per-org 30/min issue budget, global 60/min claim budget (`:119`), 2-min claim lease, single-winner CAS finish (`:149-183`), replacement revokes prior headset only on success (`:166-172`); `pod_devices` INSERT/UPDATE revoked from clients except `pod_id` (`:54-55`). Handler `pair-device/handler.ts:42-82` releases the lease on failure; stable GoTrue id (`provision-session.ts:17-33`). Dashboard uses the RPC (`lib/devicePairing.ts`); headset input is 8-hex (`ui/screens/PairingScreen.kt:57,153`). 9 SQL + 5 handler tests. | C6, C7 (low). GoTrue `createUser({id})` must be confirmed on the target project (§4). |
| B3 booking code | **Closed** | `20261013041627…sql:184-194` uniform 6-digit draw; `:337-357` bounded 64-draw insert with `on conflict (booking_code) do nothing`, exception `54000` → 503. Scanner/offline/email contract (`\d{6}`) unchanged and now correct. | C8 (low): global lifetime ceiling of 1,000,000 codes. |
| B5 assignment loss | **Closed** | `20261013044622…sql:31-88` `set_schedule_assignment`: admin check, event lock, expected id+revision CAS, single UPDATE so capacity/tenant triggers roll back atomically; `clear_event_schedule` (`:90-104`); mutations admin-only (`:18-29`). `hooks/useTimeslots.ts:94-140` throws to callers and refetches; tests `scheduling-ui-errors.test.tsx`. | C9 (low): station UI still shows controls RLS rejects. |
| B7 role escalation | **Closed** | `20261013044439…sql:63-149` membership trigger: no self role change, no self removal, admin cannot touch owner rows, last-owner protection, service-role grants require an attested unclaimed invitation whose issuer is still authorized; invitation trigger (`:10-61`) server-sets `invited_by`/`role_authorized_by`. Tests `schema-authority.test.mjs:31-195` (reproduced). | Historical invitations need reissue (§4). |
| B8 single-401 wipe | **Closed** | `service/UnauthorizedHeartbeatPolicy.kt:4-17` (3 consecutive), reset on success (`HeartbeatService.kt:503`), credentials preserved with backoff (`:448-457`). | — |
| M2 command before state | **Closed** | Preflight on scoped queue before any insert (`hooks/usePodControlActions.ts:20`); automation skips pods with pending edits (`hooks/useAutomaticPodUpdates.ts:21-26`). | — |
| M3 WAN-down | **Closed** | `lib/networkFailure.ts` classifies transport/502–504 only; `hooks/usePods.ts:150-170` queues schema-valid edits on network failure; scanner falls back only on network failure, never on 401/409 (`components/QrScannerDialog.tsx:106-115`); setup requests likewise (`hooks/useSetupRequests.ts:150-157`). | — |
| M4 stale online | **Closed** | `lib/deviceFreshness.ts:1-5`: presence, `last_seen_at` < 45 s, or heartbeat < window; stored status ignored (`hooks/usePodDevices.ts:238`). | **C4** (§3): clock-skew regression. |
| M5 outcomes invisible | **Closed** | `hooks/useCommandOutcomes.tsx` tenant-filtered query + realtime + 5 s poll; labels distinguish failed / durable expiry / unconfirmed deadline / ack (`:12-22`); rendered via `components/CommandOutcomeStatus.tsx`. | C5 (publication) affects freshness in fresh environments. |
| M6 provisioning import | **Closed** | `ui/MainActivity.kt:308` returns unless `BuildConfig.ALLOW_ADB_PROVISIONING`; false in defaultConfig/debug/release, true only in `localSmoke`/`provisioning` (`build.gradle.kts:27,54,62`); internal activities `exported="false"`. Release bytecode inspection is the Android stream's claim, not reproduced here. | — |
| M7 sleeping-headset TTL | **Closed as UX** | Hints trigger immediate authenticated polls; unconfirmed deadlines are labelled, not inferred as success (`useCommandOutcomes.tsx:17-19`). TTL remains 45 s (`lib/deviceCommands.ts:106`). | Accepted trade-off. |
| M9 venue zone | **Closed in code** | `hooks/useEvents.ts:164-172,378-380`, `components/EventTimeZoneField.tsx`, `lib/eventTimeZone.ts`; public page explains unconfigured zone (`pages/BookingPage.tsx:262`; `get-availability/index.ts:174-175`); offline PIN cache uses venue date (`lib/offlineSync.ts:70-75`). | Operator must configure each live event (§4). |

Also verified: heartbeat input validation (`device-heartbeat/validation.ts`), tenant-
scoped pending-command drain (`pending-commands.ts:23-24`), ack CAS with tenant filter
(`device-ack-command/handler.ts`, `index.ts:9-17`), configured Vault cron wrappers with
origin-only URL validation (`20261013045458…sql:7-58`), `config.toml` declares
`verify_jwt = false` for pair/heartbeat/ack and public booking functions (`:59-80`).

## 3. New findings in the repaired code

### Code blockers (need repair)

**C1 — The realtime hint reuses the fleet firmware's executable `command` event: mixed-version rollout fails every `launch`/`set_volume` and reports it as acknowledged**

- New dashboard sends `event: 'command'` with `payload: {}` (`hooks/usePodLiveChannel.ts:407-411`, `lib/commandHint.ts:3`). New firmware ignores content (`RealtimeManager.kt:319-322`), but the headsets currently installed on the fleet run the committed firmware (`git show HEAD:…/CommandExecutor.kt`), which executes the broadcast: `handleLaunch({})` → `Failed("Missing video_file_name in payload")` (`:123-126`), records the id in `executedIds` (`:84`), and when the heartbeat redelivers the real durable command with the same id it **re-acks "ack" without executing** (`:84-88`). Result: no playback, DB status `ack`, new outcome UI says "acknowledged by headset".
- Old firmware can still join the channel under the new policy (bound device, receive allowed), and its rejected telemetry broadcasts do not abort `connect()`, so the hint path is live for it.
- The companion app version is not reported in heartbeats (`network/models/Models.kt:16` only carries Android firmware), so a "fleet fully upgraded" precondition cannot be verified from the backend.
- Fix (small): publish hints under a new event name (e.g. `command_hint`) and subscribe to that name in the new firmware (`RealtimeChannelProvider.kt:177`); old firmware then ignores hints and keeps working via the durable poll. Add a wire test asserting the dashboard never emits `event: 'command'`. Alternative without code: hard rollout order (all headsets re-sideloaded before the dashboard deploy) plus ADB verification of every unit — fragile, so I classify this as a code blocker.

**C2 — `app_settings` cannot be written by any dashboard user on the migrated schema (floor dimensions, intro videos, consent text)**

- `20261013043626…sql:27-49` revokes all client privileges and re-grants only `SELECT` on `app_settings` to `authenticated`; the only `app_settings` policy in the whole chain is the read policy (`000002_rls_policies.sql:41-46`). No INSERT/UPDATE policy exists anywhere.
- Dashboard writes: `components/settings/IntroVideoSettings.tsx:141-159`, `hooks/useFloorDimensions.ts:65-69`, `components/ConsentEditor.tsx:83-87` (10 call sites).
- Reproduced on the real migrated schema (PGlite probe): `insert into app_settings …` as `admin`, `super_admin`, and platform owner → `42501 permission denied for table app_settings`; `service_role` succeeds. The compatibility test (`schema-rls.test.mjs:236-262`) checks SELECT privileges only, so it could not catch this.
- Fix: admin-or-above INSERT/UPDATE/DELETE policy on `app_settings` plus matching grants; add a schema test exercising an admin upsert of `floor_width`/`intro_videos_enabled`.

### Medium code defects (fix before staging sign-off)

**C3 — Heartbeat returns 500 and skips the command drain when telemetry violates the new experience FK**

- `device-heartbeat/index.ts:53-54` throws on the telemetry upsert error before `readPendingCommands` (`:81`). Composite FKs `pod_device_telemetry.current_experience_id` and `pod_devices.current_experience_id → experiences(id, organization_id)` (`20261013043626…sql:108,111`) are enforced for new writes. PGlite probe: upsert with an experience id absent from the org → `23503 … pod_device_telemetry_current_experience_id_tenant_fk`.
- Trigger: an operator deletes an experience while a headset is playing it (allowed when no bookings reference it). The headset keeps reporting the stale id until playback ends; every heartbeat fails; no `stop` can be delivered; `last_seen_at` stops and the device shows offline.
- Fix: validate `current_experience_id` against the device's organization and coerce to null, and/or read pending commands independently of telemetry persistence (return `pending_commands` with a `telemetry_error` flag).

**C4 — Device freshness rejects any server timestamp ahead of the browser clock**

- `lib/deviceFreshness.ts:2` requires `now >= stamp`. `heartbeat_at`/`last_seen_at` are server times; a venue PC whose clock is behind by seconds shows fresh headsets as offline unless live presence is joined. Round-1 code tolerated negative ages. The test intends to reject a +24 h forgery (`device-freshness.test.ts:14-16`); allow a bounded future tolerance (e.g. 60–120 s) instead of zero.

**C5 — Realtime publication never includes the device/pod tables in migrations**

- Only `000008…sql:608-620` adds tables to `supabase_realtime`; `pods`, `pod_devices`, `pod_device_telemetry`, `pod_device_commands`, `setup_requests` are absent. Dashboards subscribe to all of them via `postgres_changes` (`hooks/usePodDevices.ts:99-139`, `useSetupRequests.ts`, `useCommandOutcomes.tsx:43`). A staging/fresh environment therefore has no live updates for pods/devices/commands and setup requests refresh only on the 120 s poll. Production likely has them from the Lovable era (unverified). Fix: a migration adding them (idempotent), so staging matches production.

### Low / hardening

- C6 `begin_device_pairing` consumes the **global** 60/min budget before validating input (`20261013044529…sql:119-120`); an unauthenticated flood blocks pairing for every tenant. Consider a per-code-prefix or per-org dimension in addition to the global cap.
- C7 Re-issuing a code for an already-paired headset creates a new unpaired row and, on success, leaves the old row as a revoked orphan (`:79-95,166-177`); device lists accumulate duplicates.
- C8 Booking codes are globally unique across tenants and history (`000008…sql:290`); the 6-digit space is a platform-lifetime ceiling of 1M bookings before `54000` errors.
- C9 Desktop `station_manager` sessions still render scheduling/pod controls that RLS now rejects (`pages/Dashboard.tsx:276-330`); hide or disable by role.
- C10 `PlaybackManager.play` resolves `File(videoDir, videoFileName)` without normalisation (`playback/PlaybackManager.kt:121`); admin-only input, low impact — reject path separators.
- C11 `CommandOutcomesProvider` polls 500 rows every 5 s per open dashboard in addition to realtime; acceptable now, worth a backoff when realtime is subscribed.

## 4. External verification, configuration and rollout gates (not code)

1. **Native PostgreSQL contention** (`supabase/tests/booking-races.py`): not executed on this host (`psql` absent; Colima uid 501). CI job exists (`supabase-ci.yml:44-47`); a green CI run or a Linux host run is required. PGlite proves single-connection semantics only.
2. **Real-browser suite**: implemented (8 cases) but never executed (Chromium Mach registration abort; CDP `newPage` failure). No screenshot or console evidence exists; do not record as passed.
3. **Staging migration rehearsal on a production-shaped copy**: apply the six `20261013*` migrations in order; audit rows that the `NOT VALID` constraints would reject (null `organization_id`, cross-tenant references); confirm `realtime.messages` policy creation on the managed schema; verify publication membership (C5).
4. **Historical invitations** have `role_authorized_by = NULL` → `claim-invitation`/`accept-invite` fail until reissued (`20261013044439…sql:112-123`).
5. **Fleet firmware**: all headsets must move to the 8-hex, hint-only companion; old firmware cannot pair (6-digit → 400) and is subject to C1 until replaced. There is no backend-visible app version to verify completion.
6. **GoTrue**: confirm the target project honours `auth.admin.createUser({ id })` (`pair-device/provision-session.ts:26`); the handler fails closed (503) otherwise, making pairing impossible.
7. **Vault/cron**: set `cron_supabase_url` and `cron_service_role_key`; wrappers silently no-op when unset (`20261013045458…sql:32-37`).
8. **Booking**: set `timeslot_events.time_zone` per live event (public booking and offline PIN cache both require it); set `BOOKING_APP_URL`; drain/reconcile pre-existing Stripe checkouts before deploying the immutable binding; run one real Stripe test-mode book→pay→verify→webhook→check-in cycle.
9. **Deploy**: functions must be deployed with the `config.toml` `verify_jwt` settings (`:59-84`); `checkin-booking` remains gateway-verified by design.
10. **Quest**: stereo/180°/LR/TB visual correctness, subtitle readability, comfort, device-owner lock task, real Realtime auth refresh, and endurance remain human/hardware acceptance (`docs/quest-verification.md`).

## 5. Evidence boundaries

| Check | Executed by | Proves | Does not prove |
| --- | --- | --- | --- |
| Quality gate 5 stages + Android (log 08:16) | main | lint/typecheck/305 dashboard/8 contracts/bundle; 111+56 Android JVM | runtime behaviour against Supabase |
| Deno handlers 67 | main | handler branching over stubs | SQL, GoTrue, Stripe |
| PGlite schema 103 / SQL 51 | main **and reproduced here** | policies, triggers, RPCs, RLS on the full migration chain | multi-connection locks, production data shape, managed-schema specifics |
| PGlite probes (this audit) | here | C2 and C3 failure modes on the migrated schema | — |
| Quest local protocol/playback/lifecycle | Android stream | execution against a loopback fixture | cloud Realtime/auth, visual quality |
| Browser suite, native PG races, staging Stripe/Auth/Realtime | nobody | — | — |

## 6. Summary for the repair loop

- **Code to repair now:** C1 (hint event name / wire test), C2 (`app_settings` policy + grants + schema test).
- **Code to repair before staging sign-off:** C3 (heartbeat command drain independent of telemetry FK), C4 (freshness skew tolerance), C5 (publication migration).
- **Triage:** C6–C11.
- **Gates outside code:** §4 items 1–10. Production readiness cannot be asserted until the native contention run, the browser run, and a staging rehearsal with real Stripe/GoTrue/Realtime transport have produced evidence.
