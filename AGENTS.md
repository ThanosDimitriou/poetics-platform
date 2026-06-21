# AGENTS.md

Entry point for any AI coding assistant. Read this file fully before taking action.

## Project

**Poetics Platform** — VR event operations platform. Dashboard + booking + device management for location-based VR experiences. Supabase backend, React SPA frontend, Android headset companion app.

## Git policy

**NEVER push to Git unless explicitly instructed by the operator.**
Committing is allowed. Pushing is NEVER automatic.
If you've made changes, ask before pushing. If many uncommitted changes accumulate, prompt the operator.

## Stack

- **Frontend**: React 19 + Vite + Tailwind CSS + shadcn/ui (Radix primitives)
- **Backend**: Supabase (Postgres, Auth, Realtime, Edge Functions, Storage)
- **Headset**: Android (Kotlin/Gradle, Quest 3S target)
- **Monorepo**: pnpm workspaces
- **Edge Functions**: Deno/TypeScript, deployed via Supabase CLI

## Priority reading order

Before any non-trivial task, read:

1. `docs/PROJECT_STATE.md` — high-level status of the monorepo migration and what's done.
2. Plus the spec relevant to the task:
   - Dashboard work → `docs/dashboard-realtime-expectations.md`
   - Headset / device work → `docs/headset-client.md` + `docs/headset-realtime-spec.md`
   - UI / visual work → `docs/poetics-design-system.md`
   - Local dev setup → `docs/runbooks/local-dev.md`
   - Release process → `docs/runbooks/release.md`
   - Migration history → `docs/runbooks/migration-from-lovable.md`

## Operating rules

1. **Confirm the task before implementing.** Restate the objective, list the files you will touch, flag ambiguity. Wait for confirmation unless the task is trivial.
2. **Work within the repo structure.** Do not create top-level directories without approval.
3. **Do not install dependencies silently.** Every new package requires justification.
4. **Type-check and lint before committing.** Run `pnpm typecheck` and `pnpm lint` on affected packages.
5. **Validate migrations.** Any schema change must have a corresponding migration file in `supabase/migrations/`.
6. **Edge Functions get deployed explicitly.** Deploy only when asked or when the function has changed and needs to go live.
7. **Leave the repo better than you found it.** If you touch a file with known issues, offer to fix them; do not silently leave them.

## Modules

- **`apps/headset-android/`** — VR headset companion app (Quest 3S). Dashboard-paired, realtime-driven.
- **`apps/kiosk/`** — Standalone offline kiosk APK. Fully autonomous — no dashboard, no pairing, no network. See skill `poetics-kiosk` for architecture, state model, lock-task policy, and development rules.

## Key facts

- Supabase project ref: `dwgifesmojknuwjgdxgc`
- Production URL: `https://pods.poeticsvr.com`
- The platform supports multi-tenant organizations via Supabase RLS
- `platform_owner` role is a hidden virtual `super_admin` across all orgs
- Real-time device telemetry uses Supabase Realtime with private channels

## Session starter prompt (for the operator to paste)

> Read `AGENTS.md`, then `docs/PROJECT_STATE.md`. Today's objective: [STATE IT]. Confirm understanding and list the files you plan to touch before writing code.
