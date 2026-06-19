# Poetics Platform

Owned monorepo for the Poetics dashboard, Supabase backend surface, shared contracts, and Quest headset client.

## What this is

A pnpm monorepo with three workspaces:

| Workspace | Path | Purpose |
|-----------|------|---------|
| `@poetics/dashboard` | `apps/dashboard/` | React + Vite dashboard for VR venue operators |
| `@poetics/contracts` | `packages/contracts/` | Shared TypeScript schemas and fixtures |
| Headset client | `apps/headset-android/` | Android APK for Quest 2/3 headsets |

Everything — schema, functions, dashboard, contracts, and Android client — lives in a single repo with reproducible local tooling.

## What was replaced

This repo replaces Lovable-managed scaffolding and deployment coupling with an owned workspace: local build commands, the Supabase CLI, CI templates, and an independently buildable Android project.

## What still uses Supabase

- **Postgres** remains the durable source of truth for devices, telemetry, commands, and pairing.
- **Realtime** remains the fast path for private `pods:{organization_id}` channels, presence, telemetry broadcast, and command broadcast.
- **Edge Functions** remain the boundary for pairing, heartbeat, command ack, sweeps, and file URL minting.

## Source repos

- Dashboard and backend architecture source: `ThanosDimitriou/poetics-pods`
- Quest headset client source: `iliachry/poetics-vr-player`

## Local setup

1. Copy `.env.example` to `.env` and fill in your values.
2. Run `pnpm install`.
3. Run `pnpm dev:dashboard` for the dashboard shell (Vite dev server).
4. Use `supabase start` and `supabase db reset` from the repo root for local backend work.
5. Build Android from `apps/headset-android/` with `./gradlew :app:assembleDebug` once the Android SDK is configured.

See `docs/runbooks/local-dev.md` for detailed instructions.

## Project structure

```
poetics-platform/
├── apps/
│   ├── dashboard/          React + Vite dashboard (shadcn/ui, TanStack Query)
│   └── headset-android/    Quest headset APK (Kotlin, Gradle)
├── packages/
│   └── contracts/          Shared TypeScript schemas, validators, fixtures
├── supabase/
│   ├── config.toml         Local Supabase configuration
│   ├── functions/          23 Edge Functions (Deno)
│   └── migrations/         20 SQL migrations
├── docs/                   Internal specs, runbooks, design system
├── infra/                  CI/CD templates (GitHub Actions)
├── .github/workflows/      GitHub Actions workflows
├── .agents/skills/         Agent skill definitions
├── .env.example            Required environment variables
├── pnpm-workspace.yaml     Workspace definition
└── package.json            Root scripts
```

## Environment approach

- Dashboard uses Vite env vars for Supabase URL and publishable key.
- Android uses product flavors `local`, `staging`, and `prod` with placeholder `BuildConfig` values.
- Supabase functions and migrations are checked into source control and should be promoted environment by environment instead of edited in production.

## Validation

```sh
pnpm install
pnpm --filter @poetics/contracts test
pnpm --filter @poetics/dashboard build
pnpm lint
pnpm typecheck
cd apps/headset-android && ./gradlew :app:testDebugUnitTest
cd apps/headset-android && ./gradlew :app:assembleDebug
```

## Agent handoff

Continuation context for future agents lives in `docs/PROJECT_STATE.md`.

## Git workflow

Changes are NOT automatically pushed. The agent commits and pushes only when explicitly asked. If many uncommitted changes accumulate, the agent will prompt you.

## Known TODOs

- Tighten dashboard auth and organization context once the owned membership flow is moved over.
- Finish headset feature migration beyond the core pairing, realtime, heartbeat, and ack skeletons.

