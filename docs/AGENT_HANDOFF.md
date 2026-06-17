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
- Production migrations `000001` through `000007` are applied
- Production Edge Functions deployed:
  - `pair-device`
  - `device-heartbeat`
  - `device-ack-command`
  - `device-presence-sweep`
  - `mint-file-url`

### Dashboard

- `apps/dashboard` was bulk-synced from `poetics-pods`
- The copied dashboard now builds successfully in this monorepo
- Lovable-specific runtime coupling was removed:
  - removed `@lovable.dev/cloud-auth-js`
  - removed `lovable-tagger`
  - removed `src/integrations/lovable/index.ts`
  - replaced Lovable OAuth broker usage with direct `supabase.auth.signInWithOAuth(...)`
  - removed Lovable preview-specific service-worker logic
  - normalized Lovable branding metadata in `index.html`
- The copied dashboard is intentionally closer to source parity than to monorepo cleanliness

### Headset

- `apps/headset-android` was bulk-synced from `poetics-vr-player`
- Editor diagnostics are clean enough for static inspection
- Full Gradle validation is blocked on this machine because Java runtime / Android toolchain is unavailable

## Important Constraints

- Preserve current dashboard functionality, logic, and design from `poetics-pods`
- Preserve current headset functionality/logic from `poetics-vr-player`
- Avoid reintroducing Lovable-specific auth/tooling/platform dependencies
- Keep Supabase as the backend
- Do not mutate production infrastructure unless explicitly instructed
- Do not add real secrets to tracked files

## Known Reality

The copied dashboard does **not** currently satisfy the stricter monorepo-wide lint/type hygiene bar. That is expected after the parity sync. The build passes, but lint/type cleanup is still needed if the repo should be clean under the root validation commands.

## Recommended Next Steps

### 1. Dashboard normalization without behavior drift

Focus on `apps/dashboard` only.

Targets:

- make `pnpm --filter @poetics/dashboard lint` pass
- make `pnpm --filter @poetics/dashboard typecheck` pass if it does not already
- do not materially change UI, route behavior, or user-facing flows
- keep direct Supabase auth, not Lovable auth

Preferred approach:

- fix lint/type problems in place instead of broad rewrites
- preserve route structure and component structure from `poetics-pods`
- only replace platform glue or broken typings, not app behavior

### 2. Headset parity validation

Once environment permits:

- install/use Java 17
- run from `apps/headset-android`:
  - `./gradlew :app:testDebugUnitTest`
  - `./gradlew :app:assembleDebug`
- fix only actual parity-breaking or build-breaking issues
- avoid redesigning architecture unless required by build/runtime errors

### 3. Production-backed smoke checks

The following are already in place and should be reused for validation:

- dashboard local env points at production Supabase in `apps/dashboard/.env.local`
- Supabase project is linked locally
- migrations/functions are already deployed

Useful smoke checks:

- login page renders and Google OAuth starts correctly
- invite acceptance flow still works with direct Supabase OAuth
- `/app` loads with real session and organization membership
- pod/device/setup-request flows operate against the deployed schema/functions

## Files Most Likely To Need Attention

### Dashboard

- `apps/dashboard/src/hooks/useAuth.ts`
- `apps/dashboard/src/pages/LoginPage.tsx`
- `apps/dashboard/src/pages/InviteAcceptPage.tsx`
- `apps/dashboard/src/integrations/supabase/*`
- `apps/dashboard/src/hooks/**/*`
- `apps/dashboard/src/components/**/*`
- `apps/dashboard/vite.config.ts`
- `apps/dashboard/eslint.config.js`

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

### Headset

```bash
cd apps/headset-android
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebug
```

## Notes For The Next Agent

- The objective is not to re-scaffold again
- The objective is not to simplify the app back down
- The correct mindset is: preserve parity, remove platform coupling, tighten correctness, validate carefully
- If you need to make something less identical to source, do it only to remove broken tooling/platform assumptions or to fix monorepo integration
