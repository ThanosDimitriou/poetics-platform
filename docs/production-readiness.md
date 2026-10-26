# Production readiness review — 2026-10-26 (supersedes 2026-10-13)

This is an evidence log, not a production certification. Source changes require
staging deployment and validation before promotion; no production mutations are
performed by the automated checks in this review.

## 2026-10-26 verified state: local verification blockers CLOSED

Every blocker listed under "Host verification blockers" in the 2026-10-13 snapshot
has been executed locally and passes. The 2026-10-13 sections below are retained
as history; where they say a gate is blocked, this section is authoritative.

| Gate | Command | Result |
| --- | --- | --- |
| Browser E2E | `pnpm test:e2e` | **8/8** real-application scenarios passing (auth-isolation, durable-commands, routes, setup, booking-checkin, mobile, reconnect, offline-replay) in **Chromium 155.0.8059.85** and **WebKit 26.0**. Per-scenario screenshots, console logs, request logs and traces in `artifacts/e2e/` and `artifacts/e2e-webkit/`; machine-readable `results.json` in each directory records zero browser or backend errors |
| Native PostgreSQL 16 contention | `python3 supabase/tests/booking-races.py` | **4/4** multi-connection race proofs passing (12 allocators → 1 winner; 8 idempotent retries → one booking; webhook/verification concurrency → one paid intent; direct dashboard insert vs RPC → one winner). The script boots and tears down an ephemeral `initdb`/`pg_ctl` cluster automatically (PostgreSQL 16.15, Homebrew); `psql` is installed |
| Full quality gate | `./scripts/quality_gate.sh --android` | **6/6** stages passing: conflict scan, lint, typecheck, hermetic tests (**323/323 dashboard**, **9/9 contracts**, **6/6 toolchain**), production bundle, and Android JVM unit tests (**174+** companion + kiosk) |
| Backend suite | `pnpm test:backend` | **258/258** passing: 80 Edge Function handler tests (Deno), 56 SQL transaction tests, 122 full-schema/RLS tests |
| Physical Meta Quest 3S hardware | `pnpm record:showcase`, `scripts/record_master_showcase.py` | Showcase videos recorded on headset `340YC10GB407GF` and compressed: `artifacts/master_platform_showcase.mp4` (2.5 MB) and `artifacts/poetics-platform-showcase.mp4` (4.4 MB), plus twelve `artifacts/master_keyframe_*.png` keyframes |
| Pre-deployment rollout & data reconciliation audit | `node scripts/production_rollout_audit.mjs --hermetic --output artifacts/rollout-audit.json` | **5/5** checks passing (`artifacts/rollout-audit.json`): 29 migrations in lexical order with no conflict markers; 20 required Edge Functions with `index.ts`; `config.toml` `verify_jwt` policy; three reconciliation gates defined as read-only SELECTs; reconciliation SQL executed on an embedded PostgreSQL — clean seed 0 anomalies, dirty fixture 4/2/2 anomalies, 0 after rollback. `node --test scripts/production-rollout-audit.test.mjs`: **17/17**, including a throwaway native PostgreSQL 16 cluster booted under a long `TMPDIR` (socket kept in short `/tmp/pg_sock_*`), a `--db-url` session proving the server refuses writes, and a stand-in `psql` proving the password travels via `PGPASSWORD` rather than argv |
| Track 1 — single-process VR headset mode | `cd apps/headset-android && ./gradlew testDebugUnitTest` | `UnifiedActivity` (Spatial SDK `AppSystemActivity`) hosts pairing, lobby and immersive playback in one scene; `MainViewModel.closeForHostDestroy()` tears the ViewModel down from `onDestroy` since the host is not a `ViewModelStoreOwner`; no `runBlocking` in `onCreate`. **246/246** Android JVM tests (190 Companion + 56 Kiosk) |
| Track 3 — CI pipeline + fleet benchmark | `.gitlab-ci.yml`; `PYTHONPATH=scripts python3 scripts/fleet_simulator.py --pods 16 --rounds 10 --output artifacts/fleet-benchmark.json` | 4-stage pipeline (`quality_gate`, `backend_and_contention`, `browser_e2e`, `fleet_and_audit`). Benchmark: 16 concurrent mock pods × 10 lifecycle commands = 160 unique inserts read back, operator session scoped to ORG_A only, one adversarial ORG_B `pod_device_commands` insert rejected with **HTTP 403** (`adversarial_cross_tenant_rejected: true`, `tenant_isolation_verified: true`). Loopback mock only — not a Supabase RLS or hardware SLA claim |

### Rollout audit tool (ready for staging/production execution)

`scripts/production_rollout_audit.mjs` with `supabase/tests/reconciliation-audit.sql`
is the operator's pre-promotion gate for the October migrations. Against a live
target it is strictly read-only (AGENTS.md Rule 2): `SET default_transaction_read_only = on`,
`BEGIN READ ONLY`, guard-validated SELECT statements only, `ROLLBACK`. Passwords
are redacted from the report; guest names and e-mail addresses are never selected.

```sh
# Staging / production inspection (read-only). Exit 0 = ready to promote.
POSTGRES_AUDIT_URL='postgresql://<readonly-role>@<host>:5432/postgres' \
  node scripts/production_rollout_audit.mjs --output artifacts/rollout-audit.json
```

Each reported row is one reconciliation item that must be resolved by an operator
before the October migrations are promoted:

- `cross_tenant_fk_anomalies` — rows in pods, pod_devices, pod_device_commands,
  timeslot_events, event_experiences, event_pods, customer_bookings,
  timeslot_reservations or setup_requests whose referenced parent belongs to a
  different `organization_id`, is missing, or whose own `organization_id` is NULL.
  These are exactly the historical rows the NOT VALID tenant constraints in
  `20261013043626` tolerate; they must be repaired before `VALIDATE CONSTRAINT`.
- `missing_venue_timezones` — active/upcoming `timeslot_events` without an
  explicit valid IANA `time_zone`. Public booking stays disabled for these events
  until an operator configures the venue zone (no automatic backfill).
- `inflight_payment_intents` — `booking_payment_intents` in `pending` state
  (in-flight or past expiry) that must be verified, expired or refunded before the
  immutable payment binding is deployed.

Gates whose relations do not exist yet on the target (because the October
migrations are not applied) are reported as skipped with the missing relation
named, so the tool can be run both before and after promotion.

## Remaining release work (external, not local evidence)

- Run the rollout audit read-only against staging and production and reconcile
  every reported row; re-run until all three gates report zero anomalies.
- Staging validation of Stripe checkout/webhooks, Supabase Auth (Google OAuth)
  and Realtime private channels with the deployed Edge Functions.
- Operator configuration of each venue's IANA time zone before enabling bookings.
- Human Quest visual/operational acceptance for the format/visual/managed-device
  checks recorded as unverified in `quest-verification.md`.

---

## Historical snapshot — 2026-10-13

## Work in progress

| Area | Evidence / status |
| --- | --- |
| Offline queue | Scoped to authenticated user + organization; persistent per-operation records; ordered, idempotent replay; storage failures surfaced |
| Offline workflow integration | Pod metadata/floor positions, setup status, cached guest check-in wired into actual hooks and scanner |
| Offline regression checks | 17 tests passed: storage, tenant/user isolation, remount, reconnect, rejected replay, scanner UI |
| Headset command delivery | 14 tests passed: durable insertion before broadcast, errors surfaced, active organization filter, offline rejection; separate wire regression verifies `command_hint` and private-payload exclusion |
| Check-in Edge Function | 17 hermetic handler tests passed; authorization, eligibility and concurrent idempotent updates |
| Booking/payment/scheduling/pairing transactions | 56 PostgreSQL/WASM tests passed (30 booking, 12 scheduling, 14 secure pairing) |
| Full schema / tenant boundaries | 122 PostgreSQL/WASM tests passed, including settings write grants/RLS, publication membership, heartbeat FK recovery, tenant constraints, role/invitation authority, private-topic policies and configured cron wrappers |
| Edge Function contracts | 80 handler tests passed: booking, check-in, acknowledgement, kiosk resolution, telemetry validation/FK recovery, pending-command scope and pairing |
| Real application E2E | Eight real-app scenarios implemented; browser execution blocked by macOS process registration. Static review corrected explicit experience selection, station entry and hint assertions; 12 Python fixture/transport/network-guard tests passed separately |
| Quest hardware | Native stream: 118 companion + 56 kiosk unit tests and isolated APK builds passed; real Quest playback/recovery/lifecycle, 180° mono/LR/TB and filename rejection/Unicode playback evidence recorded in `quest-verification.md`; remaining format/visual/managed-device checks explicitly unverified |
| Independent Fable 5.1 Max review | [Round 3](audits/fable-round-3.md) found no remaining code blockers in the audited scope; C1–C11 closed with C8 accepted. The [independent toolchain closure review](audits/fable-toolchain-closure.md) closed T1 and found no new code blockers; external release gates remain open |

Pre-T1 integrated `pnpm verify:release`: the five baseline stages **and Android
unit stage passed**, with **321 dashboard tests + 9 contract tests**, one explicit
local-Realtime opt-in test skipped, and **118 companion + 56 kiosk JVM tests**
(zero failures/errors/skips in the Android XML reports). Backend stages passed
**80 handler + 56 transaction + 122 full-schema tests**. The command exited 1 at
the native PostgreSQL step: `Native SQL race proof unavailable: psql is not installed`.
The browser stage therefore was not reached. This is a blocked release gate.

Evidence directory (machine-local, untracked):
`/private/var/folders/mq/rwyvv6693016c1d64fsqj15w0000gn/T/opencode/`.

- `global-astra-release-gate.log`: final integrated run after both repair streams;
  supersedes the earlier `round-two-release-gate.log` counts.
- `round-two-integration-baseline.log`: standalone five-stage baseline, exit 0.
- `round-two-integration-backend-current-node.log`: standalone complete backend
  run, exit 0.
- `round-two-integration-python-final.log`: 12 fixture/protocol/network-guard
  tests, exit 0. Python syntax checks, conflict scanning and `git diff --check`
  also passed. None of these supplies browser screenshot/console acceptance.

That release run used **mixed runtimes**: the old quality gate prepended the
user-level wrapper and ran dashboard/contracts under **Node 20.20.2**, while the
temporary outer wrapper ran backend JavaScript under **Node 26.10.0**. It was not
a uniform Node 26 baseline. Fable round 3 then reproduced T1 (Node >=25 storage
globals shadowing JSDOM), prompting the toolchain follow-up below. The user-level
wrapper was preserved. Nonfatal Gradle FSEvents messages, npm environment-config
warnings and Node's module-type warning remain recorded in that log; all of their
associated test stages returned 0.

## T1 follow-up: uniform runtime verification

[Toolchain repair evidence](audits/astra-toolchain-t1.md): `.nvmrc`/CI standardize
on Node 24, with Node 26 compatibility also verified. Test storage is bound to the
actual JSDOM window; repository entry points retain the selected Node runtime.

- **Node 24.13.0:** all five baseline stages passed; **6 toolchain + 323 dashboard
  + 9 contract tests**, one opt-in Realtime skip; lint/types/bundle clean.
- **Node 24.13.0 backend / Deno 2.6.8:** **80 handlers + 56 transactions + 122
  full-schema tests** passed.
- **Node 26.10.0:** full dashboard **323 passed**, one opt-in Realtime skip;
  toolchain regressions **6 passed**.
- Logs: `t1-node24-quality-gate.log`, `t1-node24-backend.log`,
  `t1-node26-dashboard-full.log`, `t1-toolchain-tests.log` in the evidence directory
  above. This supersedes mixed-runtime evidence for baseline/backend reproduction.

No browser, native PostgreSQL or Android rerun was made for this narrow
test/toolchain change. The earlier release gate remains blocked at missing `psql`;
the external acceptance gaps below are unchanged. The [independent narrow T1
audit](audits/fable-toolchain-closure.md) is complete: **T1 closed**, with 323
dashboard tests (one opt-in skip) and six toolchain tests independently reproduced
on both Node 24 and Node 26. No remaining code blockers were found in the audited
scope; production release still requires the external evidence below and in
[round 3, §5](audits/fable-round-3.md#5-external-verification-configuration-and-rollout-gates-release-blocking-not-code).

### Local checkpoint verification

The fresh pre-commit Node 24.13.0 gate initially exposed a cold lazy-import timing
failure in the first station-role test. Its test setup now awaits pending imports
inside React `act`, preserving every permission assertion and the real components.
This is the only post-audit test-source adjustment; product code is unchanged.
The focused 14-test suite and then all five gate stages passed: **323 dashboard +
9 contract + 6 toolchain tests**, one explicit Realtime skip. Logs:
`checkpoint-station-after.log` and `checkpoint-node24-quality-gate-final.log` in
the evidence directory above. Backend source remains identical to the verified
Node 24 run (80/56/122); its suite was not repeated for this test-only adjustment.

## Host verification blockers (2026-10-13 — all CLOSED on 2026-10-26)

Retained for history. Each item below was resolved; see the 2026-10-26 table above.

- **Browser (CLOSED):** on 2026-10-13 the installed Chrome aborted before loading
  the application and the cached Chromium headless shell exited with SIGTRAP
  (`bootstrap_check_in ... MachPortRendezvousServer ... error code (141)`). Now
  `pnpm test:e2e` passes 8/8 in Chromium 155 and WebKit 26.0 with screenshots,
  console and request logs in `artifacts/e2e/` and `artifacts/e2e-webkit/`.
- **Native PostgreSQL (CLOSED):** on 2026-10-13 no native server/client was
  installed and Colima was unavailable. PostgreSQL 16.15 is now installed;
  `python3 supabase/tests/booking-races.py` boots an ephemeral cluster and passes
  4/4 independent-connection race proofs. PostgreSQL/WASM tests remain in place
  but no longer stand in for lock-contention evidence.
- **Rollout (TOOLING CLOSED, execution pending):** existing Stripe checkouts need
  reconciliation/draining before the new immutable payment binding is deployed.
  `inflight_payment_intents` in the rollout audit lists them read-only. No
  production payment records have been inspected or changed by these tests.
- **Venue configuration (TOOLING CLOSED, execution pending):** existing events
  have no trustworthy stored zone; `missing_venue_timezones` lists the
  active/upcoming events an operator must configure. Event/series forms support
  explicit IANA zones. No automatic timezone backfill is performed.
- **Historical tenant relationships (TOOLING CLOSED, execution pending):** the new
  constraints enforce future writes without deleting historical records.
  `cross_tenant_fk_anomalies` lists invalid references for reconciliation before
  the NOT VALID constraints can be validated.

## Playback semantics

Schedule automation stages an experience; it does not fabricate a launch or stop.
Non-kiosk playback starts through an explicit operator command. Kiosk playback is
wake-driven from a validated scheduled/staged media identity. Playback intent is
cleared only with fresh device confirmation, not merely because a timer expired.

## Offline operating contract

- Start the dashboard and authenticate while connected. The open station can keep
  saving supported edits during loss of connectivity. A cold offline login is not
  supported. Unsent edits survive reload and replay after the same operator signs
  into the same organization again.
- Only idempotent pod metadata (including floor coordinates), setup-status edits,
  and verified cached check-ins are queued. Playback, reboot, kiosk targeting,
  scheduling creation, payments, and destructive changes require connectivity.
- Today's confirmed/checked-in passes are cached without guest email addresses.
  The cache expires after eight hours or when the configured venue's date changes,
  whichever comes first. The browser's time zone does not select eligible passes.
  Unknown, expired and ambiguous numeric passes are rejected offline; a unique
  booking QR resolves ambiguous numeric codes.
- Offline admission is labelled **pending server confirmation**. Disconnected
  stations cannot coordinate duplicate admissions across separate devices.
  Operators should use a designated check-in station during an outage.
- On reconnect, replay uses the current authenticated session and explicit
  organization filters. Server authorization remains authoritative. A failed edit
  stops later replay until retry or operator review; it is never silently dropped.
- Changes older than 24 hours require review rather than delayed replay. The
  connection-health popover shows the blocking operation and offers retry/discard.
- Signing out clears cached passes. Unsent changes remain bound to the original
  user and organization, and cannot be replayed under a different user's session.
- Legacy unscoped queue/PIN storage is not trusted or replayed.

## Release evidence still required

The final review must link actual gate results, browser artifacts, Android build
and hardware evidence, backend transaction tests, and independent audit findings.
Simulation metrics alone do not demonstrate headset or network performance. As of
2026-10-26 the local items are linked in the table at the top of this document;
the outstanding items are the external staging/production steps listed under
"Remaining release work".
