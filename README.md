# Poetics Platform

Monorepo for the Poetics VR venue management platform — dashboard, headset client, Supabase backend, and shared contracts.

## Overview

Poetics Platform is a full-stack monorepo that powers VR venue operations. Venue operators manage pods (VR stations), timeslots, events, bookings, guests, and devices through a web dashboard. Quest headsets pair, send authenticated heartbeat telemetry, and execute durable commands. Private Realtime channels carry presence and command notifications. Shared TypeScript schemas document and validate cross-application payloads.

### What's inside

| Area | Path | Stack |
|------|------|-------|
| **Dashboard** | `apps/dashboard/` | React 18, Vite, shadcn/ui, TanStack Query, Tailwind CSS |
| **Headset client** | `apps/headset-android/` | Kotlin, Gradle, Android (Quest 2/3, APK) |
| **Standalone kiosk** | `apps/kiosk/` | Kotlin, Media3, Meta Spatial SDK; offline flat/360° playback |
| **Shared contracts** | `packages/contracts/` | TypeScript, Zod schemas |
| **Backend** | `supabase/` | Postgres, Deno Edge Functions, versioned migrations, Realtime |
| **CI/CD** | `.github/workflows/` | 4 GitHub Actions workflows |

### Backend surface (Supabase)

- **Postgres** — durable source of truth for organizations, devices, telemetry, commands, bookings, guests, timeslots, and pairing state.
- **Realtime** — private `pods:{organization_id}` channels for presence and admin command notifications. Device telemetry uses authenticated heartbeats; see [authorization and fallback semantics](docs/dashboard-realtime-expectations.md).
- **Edge Functions** — Deno functions handling pairing, heartbeat, command ack, presence sweeps, booking check-in, Stripe checkout, email (Resend), file URL minting, org management, and access requests.
- **Migrations** — versioned SQL covering core schema, RLS policies, device tables, storage buckets, cron sweeps, email infra, and data imports.

### Key features

- **Device lifecycle**: Pair Quest headsets to organizations, heartbeat tracking, command dispatch (play, pause, settings), telemetry ingestion, presence monitoring, and automatic stale-device sweeps.
- **Venue operations**: Manage pods, timeslots, events, bookings, and guest check-in/check-out.
- **Access control**: Google OAuth sign-in, organization-scoped roles (admin, operator, viewer), platform-owner super-admin, pending invitations, and access requests.
- **Payments**: Stripe integration for booking checkout, webhook handling, and session verification.
- **Kiosk mode**: On-headset kiosk experience with HTML/PDF documentation.
- **PWA / offline operations**: Service-worker precaching plus user-and-organization-scoped queues for pod metadata, floor positions, setup status and cached guest check-in. See the [offline operating contract](docs/production-readiness.md#offline-operating-contract).

## Source repos

- Dashboard and backend architecture originate from: `ThanosDimitriou/poetics-pods`
- Quest headset client originates from: `iliachry/poetics-vr-player`

## Project structure

```
poetics-platform/
├── apps/
│   ├── dashboard/            React + Vite dashboard (~50 components)
│   ├── headset-android/      Connected Quest headset APK (Kotlin, Gradle)
│   └── kiosk/                Standalone offline Quest player
├── packages/
│   └── contracts/            Zod schemas: pairing, commands, heartbeat, telemetry
├── supabase/
│   ├── config.toml           Local Supabase configuration
│   ├── functions/            Edge Functions (Deno) + _shared/ utilities
│   └── migrations/           Versioned SQL migrations
├── docs/                     Specs, runbooks, design system, kiosk manuals
├── .github/workflows/        CI: dashboard, android, contracts, supabase
├── .agents/skills/           Agent skill definitions
├── .env.example              Required environment variables
├── pnpm-workspace.yaml       Workspace definition
└── package.json              Root scripts
```

## Getting started

### Prerequisites

- Node.js ≥ 22, pnpm 10.33.0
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
| `BOOKING_APP_URL` | Checkout Edge Function | Trusted public booking origin for payment redirects |

Android local hardware tests use an isolated `localSmoke` build type with a separate
application ID. The connected player points to a loopback mock backend through
ADB reverse; tests must not use the production device token or backend.

## Validation

```sh
# Required baseline: conflict scan, lint, types, offline unit tests and build
pnpm verify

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

The baseline gate does not prove browser/device integration or production deployment
health. See [production readiness](docs/production-readiness.md) for current evidence,
offline limits and the independent audit. Showcase HTML is a demonstration, not an
end-to-end application test or hardware benchmark.

## Agent handoff

Continuation context for future agents lives in `docs/PROJECT_STATE.md`.

## Git workflow

Changes are NOT automatically pushed. The agent commits and pushes only when explicitly asked. If many uncommitted changes accumulate, the agent will prompt you.
