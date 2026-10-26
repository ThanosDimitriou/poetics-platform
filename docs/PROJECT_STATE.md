# Project State

## Current review: local verification closed, rollout audit ready (2026-10-26)

The migration is complete. October work added synchronized controls, code splitting,
offline utilities and showcase tooling. The October 13 review found incomplete
offline wiring and demonstration-only integration claims; repairs now connect the
actual workflows, harden command/check-in outcomes and add real application/device
verification. Booking/payment repairs and the independent Fable 5.1 Max audit loop
are complete: [round 3](audits/fable-round-3.md) and the [T1 toolchain closure
review](audits/fable-toolchain-closure.md) found **no remaining code blockers in
the audited scope**.

**All local verification blockers recorded on 2026-10-13 are now CLOSED.** The
host blockers (browser process registration, missing native PostgreSQL) were
resolved, and every previously unreachable gate has been executed locally:

| Gate | Command | 2026-10-26 result |
| --- | --- | --- |
| Browser E2E | `pnpm test:e2e` | **8/8** scenarios passing in **Chromium 155.0.8059.85** and **WebKit 26.0** (`artifacts/e2e/results.json`, `artifacts/e2e-webkit/results.json`) |
| Native PostgreSQL 16 contention | `python3 supabase/tests/booking-races.py` | **4/4** multi-connection race proofs passing via automatic ephemeral `initdb`/`pg_ctl` cluster bootstrap (PostgreSQL 16.15) |
| Full quality gate | `./scripts/quality_gate.sh --android` | **6/6** stages passing: 323/323 dashboard, 9/9 contracts, 6/6 toolchain, 174+ Android JVM tests |
| Backend suite | `pnpm test:backend` | **258/258** passing (80 handler + 56 SQL + 122 schema) |
| Physical Meta Quest 3S (`340YC10GB407GF`) | `pnpm record:showcase` / `scripts/record_master_showcase.py` | Showcase videos recorded and compressed: `artifacts/master_platform_showcase.mp4` (2.5 MB), `artifacts/poetics-platform-showcase.mp4` (4.4 MB) |
| Pre-deployment rollout & data reconciliation audit | `node scripts/production_rollout_audit.mjs` + `supabase/tests/reconciliation-audit.sql` | Tool complete; hermetic run **5/5** checks passing (`artifacts/rollout-audit.json`); 17/17 `node --test scripts/production-rollout-audit.test.mjs` (incl. long-`TMPDIR` socket-path and `PGPASSWORD` argv-hygiene tests). Ready for read-only staging/production execution via `--db-url` |
| Track 1 — single-process VR headset mode | `cd apps/headset-android && ./gradlew testDebugUnitTest` | `UnifiedActivity` (Spatial SDK `AppSystemActivity`) hosts pairing, lobby and 360°/180°/flat playback in one scene; **246/246** Android JVM tests (190 Companion + 56 Kiosk) |
| Track 3 — CI pipeline + fleet benchmark | `.gitlab-ci.yml`, `PYTHONPATH=scripts python3 scripts/fleet_simulator.py --pods 16 --rounds 10` | 4-stage pipeline (`quality_gate` → `backend_and_contention` → `browser_e2e` → `fleet_and_audit`); 16-pod × 10-command loopback benchmark with an ORG_A-scoped session and an adversarial ORG_B command rejected with HTTP 403 (`artifacts/fleet-benchmark.json`) |

Production release is no longer blocked on local evidence. It remains gated on
**external** steps that cannot be performed from this checkout: running the
reconciliation audit read-only against staging/production and reconciling any
reported rows, staging Stripe/Auth/Realtime validation, operator venue time-zone
configuration, and human Quest visual/operational acceptance. This is a scoped
local verification verdict, not production certification.

**Current evidence and remaining release work:** [production-readiness.md](production-readiness.md).
The notes below are historical migration evidence, not a live production status
report. In particular, recorded device connectivity and deployment statements have
not been revalidated against production during this review.

### Rollout audit tool

`scripts/production_rollout_audit.mjs` is the deterministic pre-promotion gate
for the October migrations (`20261013*`). It never mutates a database.

- `node scripts/production_rollout_audit.mjs --hermetic` (default): verifies the
  29 SQL migrations are present in lexical order with no conflict markers, the 20
  required Edge Functions have `index.ts` entry points, `supabase/config.toml`
  keeps `verify_jwt = false` for `pair-device`, `device-heartbeat`,
  `device-ack-command` and `stripe-webhook` (and `true` for the cron-only
  `device-presence-sweep`), and that `supabase/tests/reconciliation-audit.sql`
  defines the three gates as single read-only SELECT statements. It then executes
  the reconciliation SQL against an embedded PostgreSQL (PGlite from
  `supabase/tests/node_modules`, or a throwaway native PostgreSQL 16 cluster with
  `--engine native`): clean seeded schema → 0 anomalies, synthetic dirty fixture →
  expected anomalies, rolled back → 0 anomalies again.
- `node scripts/production_rollout_audit.mjs --db-url "$POSTGRES_AUDIT_URL"` (or
  the `POSTGRES_AUDIT_URL` environment variable) additionally inspects a live
  database. The session sets `default_transaction_read_only = on`, opens
  `BEGIN READ ONLY`, sends only guard-validated SELECT statements, and ends with
  `ROLLBACK`. Gates whose relations the October migrations have not created yet
  are reported as skipped with the missing relation named.
- The three reconciliation gates: `cross_tenant_fk_anomalies` (child rows whose
  parent is owned by another tenant, missing, or whose own `organization_id` is
  NULL across pods, pod_devices, pod_device_commands, timeslot_events,
  event_experiences, event_pods, customer_bookings, timeslot_reservations and
  setup_requests), `missing_venue_timezones` (active/upcoming events without a
  valid IANA `time_zone`), and `inflight_payment_intents` (pending
  `booking_payment_intents` to drain before the immutable payment binding ships).
- Report: `artifacts/rollout-audit.json` (structured JSON, exit 0 only when every
  check passes).

### Adversarial audit closure (GPT-6 Astra, Tracks 1–3)

- **Track 1 — `apps/headset-android` UnifiedActivity.** Single-process VR mode:
  `UnifiedActivity` extends the Spatial SDK `AppSystemActivity` (a plain
  `android.app.Activity`), so it owns `MainViewModel` directly and calls
  `closeForHostDestroy()` in `onDestroy` (cancels `viewModelScope`). Initial scene
  selection reads `currentScreen.value` synchronously (no `runBlocking` on the main
  thread); a video surface delivered synchronously inside `Entity.create` is
  adopted rather than treated as stale. 246/246 JVM tests (190 Companion + 56 Kiosk).
- **Track 2 — rollout audit hardening.** Ephemeral PostgreSQL clusters
  (`production_rollout_audit.mjs`, `booking-races.py`) place the Unix socket in a
  short `/tmp/pg_sock_*` directory (removed on teardown) so long `TMPDIR`s never
  exceed the 104-byte macOS `sun_path` limit; `psql` receives credentials via
  `PGPASSWORD`, never in argv.
- **Track 3 — `.gitlab-ci.yml` + fleet benchmark.** Four stages: `quality_gate`
  (quality gate + Android JVM tests), `backend_and_contention` (backend suite +
  native PostgreSQL race proofs), `browser_e2e` (Python unit + Playwright
  scenarios), `fleet_and_audit` (16-pod `fleet_simulator.py` + hermetic rollout
  audit). The simulator scopes its operator session to ORG_A, issues one
  adversarial ORG_B `pod_device_commands` insert and requires HTTP 403
  (`adversarial_cross_tenant_rejected: true`); validation uses `require()` so
  `python3 -O` cannot strip it.

## Historical baseline: dashboard migration complete

The monorepo apps now match the current production/source behavior of:

- `poetics-pods` for the dashboard
- `poetics-vr-player` for the Quest headset app

Schema parity, data import, auth, and platform-owner access are all in place.

## Current State

### Git / Deploy

- GitHub repo: `ThanosDimitriou/poetics-platform`
- Current pushed branch: `main`
- Production Supabase project linked: `dwgifesmojknuwjgdxgc`
### Migrations applied

- `000008_dashboard_parity_tables.sql` — dashboard parity schema (timeslot_events, experiences, booking/reservation/event relation tables, access requests, platform admins, invitations)
- `000009` — `pod_device_commands.created_at` / `updated_at` for export compatibility
- `000010` — `pod_device_commands.requested_by` → `text` for source operator display names
- `000011` — timeslot label columns → `text` for labels like `21:40-22:00`
- `000012_platform_owner_virtual_org_access.sql` — `platform_owner` is hidden virtual `super_admin` across all orgs
- Data import migrations: Poetics org data, Beyond EXPO event pods fix, Day 2 guest records restore
- Production Edge Functions deployed:
  - `pair-device`
  - `device-heartbeat`
  - `device-ack-command`
  - `device-presence-sweep`
  - `mint-file-url`
  - `claim-invitation`
  - `submit-access-request`
  - `accept-invite`
  - `approve-access-request`
  - `reject-access-request`
  - `platform-delete-org`
  - `get-availability`
  - `book-slot`
  - `create-checkout-session`
  - `verify-checkout-session`
  - `checkin-booking`
  - `handle-email-unsubscribe`
  - `send-transactional-email`
  - `send-booking-confirmation`
  - `stripe-webhook`

### Dashboard

- `apps/dashboard` was bulk-synced from `poetics-pods`
- The copied dashboard now passes:
  - `pnpm --filter @poetics/dashboard lint`
  - `pnpm --filter @poetics/dashboard typecheck`
  - `pnpm --filter @poetics/dashboard build`
  - `pnpm --filter @poetics/dashboard test`
- Lovable-specific runtime coupling was removed:
  - removed `@lovable.dev/cloud-auth-js`
  - removed `lovable-tagger`
  - removed `src/integrations/lovable/index.ts`
  - replaced Lovable OAuth broker usage with direct `supabase.auth.signInWithOAuth(...)`
  - removed Lovable preview-specific service-worker logic
  - normalized Lovable branding metadata in `index.html`
- The copied dashboard is intentionally closer to source parity than to monorepo cleanliness
- Google OAuth now works end-to-end through Supabase and Google consent.
- A production org/profile/member seed was added for `thanosdimitriou.design@gmail.com`:
  - current auth user: `e4e94bd4-6acf-4e82-a38f-7af1d9bcc8f1`
  - email: `thanosdimitriou.design@gmail.com`
  - platform role: `platform_owner` in `platform_admins`
  - visible org membership: `super_admin` in `Poetics` only
  - the previous visible seed membership in `Poetics Platform` was removed so platform-owner access is hidden outside Poetics
- Production RLS was minimally patched so authenticated users can read their own `organization_members` rows.
- The dashboard now reaches `/app/timeslots` with a real session and renders imported Poetics production events/reservations.
- `claim-invitation` is now deployed with working CORS preflight handling and a missing-table no-op fallback.
- Production PostgREST now exposes the copied dashboard's baseline scheduling/team tables after migration `000008`.
- Realtime browser smoke issue was resolved by simplifying the recovery watchdog so it no longer forcibly disconnects the shared Supabase socket during route/tab churn.
- Platform-owner org creation/switching is fixed. Thanos has one visible membership only (`Poetics` super_admin), but `platform_owner` is now treated as hidden `super_admin` in all orgs through helper functions/RLS.
- Platform owner UI was patched so the Organizations panel no longer depends on the brittle Radix tab state in `PlatformDashboard`; it now uses explicit buttons and conditional panels.
- `jumpIntoOrg` now navigates to `/app` after setting `poetics_active_org`, instead of reloading `/platform`.
- A test org was created and validated for hidden platform-owner access:
  - `Poetics Test Lab`
  - id `97bf3031-86c1-411b-87e1-ae1ea31243f5`
  - slug `poetics-test-lab-53r5`
  - no visible `organization_members` row for Thanos
- Existing orgs currently include `Poetics`, `Poetics Platform`, `Poetics Test Lab`, and `Testopia 2 - A new chapter`.

### Headset

- `apps/headset-android` was bulk-synced from `poetics-vr-player`
- Kotlin source, resources, tests, manifest, and key Gradle files were re-compared against `/Users/thanosdimitriou/Data/Projects/poetics-vr-player`; they are byte-for-byte aligned with the old player logic.
- Runtime backend config was intentionally changed from the old Supabase project `bvkjeemjklwufwiiobcq` to the new `dwgifesmojknuwjgdxgc` project in:
  - `apps/headset-android/app/src/main/kotlin/com/poetics/player/Constants.kt`
  - `apps/headset-android/integration-tests/src/main/kotlin/com/poetics/player/integration/IntegrationConfig.kt`
- Java 17 is available locally via Homebrew
- Android SDK is available locally at `~/Library/Android/sdk`
- Local Gradle validation now passes:
  - `./gradlew :app:testDebugUnitTest`
  - `./gradlew :app:assembleDebug`
- Latest validation after data import / function deploy still passes:
  - `JAVA_HOME=17 ./gradlew :app:testDebugUnitTest`
  - `JAVA_HOME=17 ./gradlew :app:assembleDebug`
- Debug APK was installed on connected Quest 3S (`340YC10GB506KL`) as package `com.poetics.player.lobby`, app data was cleared to remove old-project pairing/session state, storage app-op was set to `MANAGE_EXTERNAL_STORAGE: allow`, and `MainActivity` was launched.
- APK scan confirmed embedded URLs point to `https://dwgifesmojknuwjgdxgc.supabase.co` and the new Edge Function endpoints.
- Device endpoints (`pair-device`, `device-heartbeat`, `device-ack-command`, `device-presence-sweep`) were redeployed with `--no-verify-jwt`; `device-heartbeat` and `device-ack-command` require opaque device tokens, not Supabase JWT verification at the gateway.
- The connected Quest 3S was re-paired after that fix using device row `1bf2acaf-ac5b-4506-8561-22af879a847a` / Test Pod `b9050ac9-0f5f-4cfd-b058-b43e80b3a95a`. Logs verified `[RT] subscribe status: SUBSCRIBED`, presence track `ok`, telemetry send `ok`, and `realtimeActive=true` heartbeats.
- `Genesis` and `Feather` production `experiences.video_file_name` values were corrected to match the files present on the HMD: `Genesis_360.mp4` and `Feather_360.mp4`. This resolved the headset playback error caused by the imported `Genesis.mp4` filename.
- Current headset/dashboard state after the fix: Test Pod online, realtime live, Genesis playing, launch command acked. One stale expired `Genesis.mp4` launch command was marked failed so it will not be mistaken for actionable work.

## Important Constraints

- Preserve current dashboard functionality, logic, and design from `poetics-pods`
- Preserve current headset functionality/logic from `poetics-vr-player`
- Avoid reintroducing Lovable-specific auth/tooling/platform dependencies
- Keep Supabase as the backend
- Do not mutate production infrastructure unless explicitly instructed
- Do not add real secrets to tracked files

## Files Most Likely To Need Attention

### Dashboard

- `apps/dashboard/src/hooks/useAuth.ts`
- `apps/dashboard/src/pages/LoginPage.tsx`
- `apps/dashboard/src/pages/InviteAcceptPage.tsx`
- `supabase/functions/claim-invitation/index.ts`
- `supabase/functions/_shared/cors.ts`
- `apps/dashboard/src/integrations/supabase/*`
- `apps/dashboard/src/hooks/**/*`
- `apps/dashboard/src/components/**/*`
- `apps/dashboard/vite.config.ts`
- `apps/dashboard/eslint.config.js`

### Production backend

- `supabase/migrations/000001_core_schema.sql`
- `supabase/migrations/000002_rls_policies.sql`
- `supabase/migrations/000007_dashboard_owned_ops.sql`

### Headset

- `apps/headset-android/app/build.gradle.kts`
- `apps/headset-android/settings.gradle.kts`
- `apps/headset-android/gradle/libs.versions.toml`
- `apps/headset-android/app/src/main/kotlin/com/poetics/player/**/*`

## Validation Commands

### Dashboard / contracts

```bash
pnpm install
pnpm --filter @poetics/dashboard build
pnpm --filter @poetics/dashboard test
pnpm --filter @poetics/dashboard lint
pnpm --filter @poetics/dashboard typecheck
pnpm --filter @poetics/contracts test
```

Latest run after `000008`-`000011`, data import, Edge Function deploys, and realtime recovery simplification:

- `pnpm --filter @poetics/dashboard build` passed
- `pnpm --filter @poetics/dashboard build` passed again after platform owner UI/navigation patch
- `pnpm --filter @poetics/dashboard test` passed (live realtime integration test skipped because credentials are not configured)
- `pnpm --filter @poetics/dashboard lint` passed
- `pnpm --filter @poetics/dashboard typecheck` passed
- `pnpm --filter @poetics/dashboard typecheck` passed again after platform owner UI/navigation patch
- `pnpm --filter @poetics/contracts test` passed
- `supabase migration list --linked` shows `000008`, `000009`, `000010`, `000011`, and `000012` applied remotely

### Headset

```bash
cd apps/headset-android
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebug
```

Latest run with Java 17 passed both commands.
