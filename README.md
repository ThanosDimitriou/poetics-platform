# Poetics Platform

Owned monorepo for the Poetics dashboard, Supabase backend surface, shared contracts, and Quest headset client.

## Source repos

- Dashboard and backend architecture source: `ThanosDimitriou/poetics-pods`
- Quest headset client source: `iliachry/poetics-vr-player`

## What this repo replaces

This repo replaces Lovable-managed scaffolding, local tooling assumptions, and deployment coupling with owned workspace structure, local build commands, reproducible contracts, Supabase CLI layout, CI templates, and an Android project that can be built independently.

## What still uses Supabase

- Postgres remains the durable source of truth for devices, telemetry, commands, and pairing.
- Realtime remains the fast path for private `pods:{organization_id}` channels, presence, telemetry broadcast, and command broadcast.
- Edge Functions remain the boundary for pairing, heartbeat, command ack, sweeps, and file URL minting.

## Local setup

1. Copy `.env.example` to `.env` and fill in non-production values.
2. Run `pnpm install`.
3. Run `pnpm dev:dashboard` for the dashboard shell.
4. Use `supabase start` and `supabase db reset` from the repo root for local backend work.
5. Build Android from `apps/headset-android` with `./gradlew :app:assembleDebug` once the Android SDK is configured.

## Environment approach

- Dashboard uses Vite env vars for Supabase URL and publishable key.
- Android uses product flavors `local`, `staging`, and `prod` with placeholder `BuildConfig` values.
- Supabase functions and migrations are checked into source control and should be promoted environment by environment instead of edited in production.

## Agent handoff

- Continuation context for future agents lives in `docs/AGENT_HANDOFF.md`.
- A ready-to-use continuation prompt lives in `docs/NEXT_AGENT_PROMPT.md`.

## Validation

- `pnpm install`
- `pnpm --filter @poetics/contracts test`
- `pnpm --filter @poetics/dashboard build`
- `pnpm lint`
- `pnpm typecheck`
- `cd apps/headset-android && ./gradlew :app:testDebugUnitTest`
- `cd apps/headset-android && ./gradlew :app:assembleDebug`

## Known TODOs

- Port the full dashboard feature surface from `poetics-pods` onto this shell.
- Replace scaffolded Supabase function TODO sections with production logic from the source repos.
- Tighten dashboard auth and organization context once the owned membership flow is moved over.
- Finish headset feature migration beyond the core pairing, realtime, heartbeat, and ack skeletons.
