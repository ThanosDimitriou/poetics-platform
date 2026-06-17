# Agent Handoff

## Goal

Bring the monorepo apps as close as possible to the current production/source behavior of:

- `poetics-pods` for the dashboard
- `poetics-vr-player` for the Quest headset app

The repo has already moved past the earlier scaffold-only state. The current work is now a parity-and-normalization effort.

## Current State

### Git / Deploy

- GitHub repo: `ThanosDimitriou/poetics-platform`
- Current pushed branch: `main`
- Production Supabase project linked: `dwgifesmojknuwjgdxgc`
- Production schema is **not** at copied-dashboard parity yet.
- The linked project currently has:
  - `organizations`, `profiles`, `organization_members`
  - dashboard parity schema migration `000008_dashboard_parity_tables.sql` applied
  - `pending_invitations`, `experiences`, `timeslot_events`, booking, reservation, event pod, and event experience tables exposed in PostgREST
  - Poetics production export loaded from `poetics-export/poetics_data.sql` after mapping Thanos' old profile UUID to the current OAuth user UUID
  - platform-owner virtual org access migration `000012_platform_owner_virtual_org_access.sql` applied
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

## Known Reality

The copied dashboard now satisfies the package-level validation bar, but the linked production Supabase project still does **not** satisfy the copied app's schema expectations. Auth is working; schema parity is the next blocker.

Update: `000008_dashboard_parity_tables.sql` moved the linked production schema past the immediate missing-table blockers for `/app/timeslots`. The old project still reports `INACTIVE`, but the user provided a complete `poetics-export/` folder. The export was loaded into `dwgifesmojknuwjgdxgc` after compatibility migrations `000009`, `000010`, and `000011` and after mapping Thanos' old exported UUID (`4d7fcdcc-90eb-4641-9b35-c7d2c7cb0381`) to the current OAuth user UUID (`e4e94bd4-6acf-4e82-a38f-7af1d9bcc8f1`).

Update: `000012_platform_owner_virtual_org_access.sql` changes `is_org_member`, `org_role`, `is_org_admin_or_above`, and `is_org_super_admin` so `platform_owner` is hidden super_admin for every org. This preserves the requirement that platform access be hidden everywhere except Poetics while still allowing org creation, org switching, and org-scoped dashboard reads/mutations.

## Recommended Next Steps

### 1. Production schema parity

Focus on the linked Supabase project.

Targets:

- continue making the production schema match what `apps/dashboard` now expects
- `timeslot_events`, `experiences`, booking/reservation/event relation tables, access requests, platform admins, and invitation-related schema now exist via `000008`
- `000009` adds `pod_device_commands.created_at` / `updated_at` for export compatibility
- `000010` converts `pod_device_commands.requested_by` to `text` to preserve source operator display names
- `000011` converts timeslot label columns to `text` to preserve labels such as `21:40-22:00`
- `000012` makes `platform_owner` hidden virtual `super_admin` across all orgs using helper functions/RLS
- validate RLS for direct dashboard reads, especially `organization_members`

Preferred approach:

- inspect the live schema before applying migrations blindly
- apply only the missing schema/policy pieces needed to support the copied app
- keep auth/provider fixes already made in place

### 2. Production-backed dashboard smoke checks

The following are already in place and should be reused for validation:

- dashboard local env points at production Supabase in `apps/dashboard/.env.local`
- Supabase project is linked locally
- Google OAuth provider is enabled in Supabase
- `claim-invitation` is deployed and CORS-valid for `http://localhost:4173`

Useful smoke checks:

- login page renders and Google OAuth completes through Google consent
- `/app` loads with a real session and lands past auth gating
- identify the next live runtime errors now that the baseline scheduling tables exist
- after schema parity fixes, rerun pod/device/setup-request/reporting flows

Current smoke results:

- `/app/timeslots` renders authenticated app shell with imported Poetics data; latest smoke showed `Poetics x Beyond EXPO 2026 - Day 1`, pods, reservations, and assignments.
- `/app/events`, `/app/experiences`, `/app/guests`, `/app/reports`, `/app/devices`, `/app/settings#team`, `/app/floor-map`, and `/app/control` render without page or console errors against imported Poetics data.
- Browser one-by-one Realtime probes for `pods`, `experiences`, `timeslot_events`, `event_pods`, `timeslot_reservations`, `timeslot_assignments`, `timeslot_blocked_slots`, `setup_requests`, `pod_devices`, and `pod_device_telemetry` all reported `SUBSCRIBED`.
- Safe Edge Function smoke checks passed: `get-availability` returns imported event availability for token `15a2998a30d9`, invalid availability/invite tokens return expected 404s, and CORS preflight is valid for `book-slot` and `submit-access-request`.
- Note: a dependency-free extra row named `Test Pod` exists in Poetics (`b9050ac9-0f5f-4cfd-b058-b43e80b3a95a`, created 2026-06-17 15:47 UTC). It was not in the export's 4-pod count. It has no devices, event_pods, assignments, blocked slots, bookings, or setup requests. It was left in place pending explicit deletion approval.
- Platform-owner RLS smoke passed from the authenticated browser session: all orgs are selectable via PostgREST, `org_role` returns `super_admin` for non-member test orgs, `is_org_member` returns true virtually, and `/app/control` renders inside `Poetics Test Lab` with an empty-org state.
- Platform UI smoke passed: Organizations panel renders `New organization`, `Poetics Test Lab`, `Testopia 2 - A new chapter`, and `Poetics`; Jump in on `Poetics Test Lab` lands in `/app/control` with `poetics_active_org=97bf3031-86c1-411b-87e1-ae1ea31243f5`.

### 3. Old Poetics org data copy

- Source project: `gglhnpgifktwrnoophqy` (`Poetics Pods DB`)
- Target project: `dwgifesmojknuwjgdxgc` (`Poetics Platform`)
- Source project status remains `INACTIVE`, but the user provided `poetics-export/` with a scoped export.
- The export has been imported into the target project.
- Imported org: `00000000-0000-0000-0000-000000000001` (`Poetics`, slug `poetics`)
- Row-count verification matched the export for org-scoped tables: 1 organization, 7 memberships, 10 pending invitations, 9 app settings, 9 experiences, 4 pods, 25 pod devices, 24 telemetry rows, 6 pod commands, 12 events, 24 event pods, 24 event experiences, 427 reservations, 285 assignments, 6 blocked slots, 10 booking tokens, 303 customer bookings, and 19 setup requests. Non-org counts verified: 7 profiles, 24 telemetry rows, 1 platform admin row for Thanos.

### 4. Headset follow-up

- keep the successful Java 17 + Android SDK setup in mind for future local validation
- if headset changes are made, rerun:
  - `./gradlew :app:testDebugUnitTest`
  - `./gradlew :app:assembleDebug`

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

## Notes For The Next Agent

- The objective is not to re-scaffold again
- The objective is not to simplify the app back down
- The correct mindset is: preserve parity, remove platform coupling, tighten correctness, validate carefully
- If you need to make something less identical to source, do it only to remove broken tooling/platform assumptions or to fix monorepo integration
- The auth stack is no longer the main blocker. The next blocker is production schema drift versus the copied dashboard.
- The fastest current discriminators are the live runtime errors on `/app/timeslots`, which currently report missing `public.timeslot_events` and `public.experiences`.
- Do not undo the seeded org/member or the `organization_members` read policy unless you first replace them with a correct broader migration-backed solution.
- Next requested task B: make dashboard ↔ headset connection absolutely robust/reliable. The user is open to stripping VR player features that disrupt the flow. Preserve the reliable path first: pair, heartbeat, realtime subscribe/presence/telemetry, command delivery/ack, video launch/stop. Treat advanced/fragile player behavior as secondary.
