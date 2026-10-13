# Production readiness review — 2026-10-13

This is an evidence log, not a production certification. Source changes require
staging deployment and validation before promotion; no production mutations are
performed by the automated checks in this review.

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

## Host verification blockers

- **Browser:** installed Chrome aborts before loading the application. Cached
  Chromium headless shell, even using the approved temporary directory, reports
  `bootstrap_check_in ... MachPortRendezvousServer ... error code (141)` and exits
  with SIGTRAP. Attaching to an existing dedicated loopback automation browser
  also failed to create an isolated page. No browser scenario or screenshot is
  marked passed. Example diagnostic artifacts:
  `/private/var/folders/mq/rwyvv6693016c1d64fsqj15w0000gn/T/opencode/e2e-approved-temp/results.json`.
- **Native PostgreSQL:** no native server/client is installed; the Colima Docker
  socket is absent, and Colima startup reports `unknown userid 501`. The native
  independent-connection test is implemented and included in Supabase CI, but has
  not run locally. PostgreSQL/WASM tests do not replace lock-contention evidence.
- **Rollout:** existing Stripe checkouts need reconciliation/draining before the
  new immutable payment binding is deployed. No production payment records have
  been inspected or changed by these tests.
- **Venue configuration:** existing events have no trustworthy stored zone. An
  operator must explicitly set their IANA venue zone before enabling bookings;
  event/series forms now support this. No automatic timezone backfill is performed.
- **Historical tenant relationships:** the new constraints enforce future writes
  without deleting historical records. Existing invalid references need a data
  audit and reconciliation before those constraints can be fully validated.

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
Simulation metrics alone do not demonstrate headset or network performance.
