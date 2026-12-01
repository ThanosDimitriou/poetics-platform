# Poetics Platform

Monorepo for the Poetics VR venue management platform — dashboard, headset client, Supabase backend, and shared contracts.

## Overview

Poetics Platform is a full-stack monorepo that powers VR venue operations. Venue operators manage pods (VR stations), timeslots, events, bookings, guests, and devices through a web dashboard. Quest headsets pair, heartbeat, receive commands, and stream telemetry over Supabase Realtime. A shared TypeScript contract package ensures type safety across the dashboard and headset boundary.

### What's inside

| Area | Path | Stack |
|------|------|-------|
| **Dashboard** | `apps/dashboard/` | React 18, Vite, shadcn/ui, TanStack Query, Tailwind CSS |
| **Headset client** | `apps/headset-android/` | Kotlin, Gradle, Android (Quest 2/3, APK) |
| **Shared contracts** | `packages/contracts/` | TypeScript, Zod schemas |
| **Backend** | `supabase/` | Postgres, 22 Edge Functions (Deno), 22 migrations, Realtime |
| **CI/CD** | `.github/workflows/` | 4 GitHub Actions workflows |

### Backend surface (Supabase)

- **Postgres** — durable source of truth for organizations, devices, telemetry, commands, bookings, guests, timeslots, and pairing state.
- **Realtime** — private `pods:{organization_id}` channels for presence, telemetry broadcast, and command broadcast.
- **Edge Functions** — 22 Deno functions handling pairing, heartbeat, command ack, presence sweeps, booking check-in, Stripe checkout, email (Resend), file URL minting, org management, and access requests.
- **Migrations** — 22 versioned SQL migrations covering core schema, RLS policies, device tables, storage buckets, cron sweeps, email infra, and data imports.

### Key features

- **Device lifecycle**: Pair Quest headsets to organizations, heartbeat tracking, command dispatch (play, pause, settings), telemetry ingestion, presence monitoring, and automatic stale-device sweeps.
- **Venue operations**: Manage pods, timeslots, events, bookings, and guest check-in/check-out.
- **Access control**: Google OAuth sign-in, organization-scoped roles (admin, operator, viewer), platform-owner super-admin, pending invitations, and access requests.
- **Payments**: Stripe integration for booking checkout, webhook handling, and session verification.
- **Kiosk mode**: On-headset kiosk experience with HTML/PDF documentation.
- **PWA**: Dashboard supports offline install with service worker precaching.

## Source repos

- Dashboard and backend architecture originate from: `ThanosDimitriou/poetics-pods`
- Quest headset client originates from: `iliachry/poetics-vr-player`

## Project structure

```
poetics-platform/
├── apps/
│   ├── dashboard/            React + Vite dashboard (~50 components)
│   └── headset-android/      Quest headset APK (Kotlin, Gradle)
├── packages/
│   └── contracts/            Zod schemas: pairing, commands, heartbeat, telemetry
├── supabase/
│   ├── config.toml           Local Supabase configuration
│   ├── functions/            22 Edge Functions (Deno) + _shared/ utilities
│   └── migrations/           22 SQL migrations
├── docs/                     Specs, runbooks, design system, kiosk manuals
├── .github/workflows/        CI: dashboard, android, contracts, supabase
├── .agents/skills/           Agent skill definitions
├── .env.example              Required environment variables
├── pnpm-workspace.yaml       Workspace definition
└── package.json              Root scripts
```

## Getting started

### Prerequisites

- Node.js ≥ 20, pnpm ≥ 10
- Supabase CLI (`brew install supabase/tap/supabase`)
- Android SDK + JDK 17 (for headset builds)

### Setup

1. **Clone and install**
   ```sh
   git clone git@github.com:ThanosDimitriou/poetics-platform.git
   cd poetics-platform
   cp .env.example .env   # fill in your Supabase project values
   pnpm install
   ```

2. **Dashboard**
   ```sh
   pnpm dev:dashboard     # Vite dev server on port 8080
   ```

3. **Local Supabase**
   ```sh
   supabase start
   supabase db reset
   ```

4. **Headset APK**
   ```sh
   cd apps/headset-android
   ./gradlew :app:assembleDebug
   ```

See `docs/runbooks/local-dev.md` for detailed instructions.

## Environment variables

| Variable | Used by | Purpose |
|----------|---------|---------|
| `VITE_SUPABASE_URL` | Dashboard | Supabase project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Dashboard | Publishable API key |
| `VITE_DEFAULT_ORGANIZATION_ID` | Dashboard | Default org UUID |
| `SUPABASE_URL` | Edge Functions | Supabase project URL |
| `SUPABASE_ANON_KEY` | Edge Functions | Anonymous key |
| `SUPABASE_SERVICE_ROLE_KEY` | Edge Functions | Service role (admin) key |

Android uses Gradle product flavors (`local`, `staging`, `prod`) with `BuildConfig` values.

## Validation

```sh
# Contracts
pnpm --filter @poetics/contracts test

# Dashboard
pnpm --filter @poetics/dashboard lint
pnpm --filter @poetics/dashboard typecheck
pnpm --filter @poetics/dashboard test
pnpm --filter @poetics/dashboard build

# Headset
cd apps/headset-android
./gradlew :app:testDebugUnitTest
./gradlew :app:assembleDebug
```

Or run all CI checks locally via the GitHub Actions workflows.

## Agent handoff

Continuation context for future agents lives in `docs/PROJECT_STATE.md`.

## Git workflow

Changes are NOT automatically pushed. The agent commits and pushes only when explicitly asked. If many uncommitted changes accumulate, the agent will prompt you.

