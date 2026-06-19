---
name: poetics-dashboard-verification
description: "Poetics dashboard verification workflow. Use before claiming dashboard work is complete, after changing React, Vite, Tailwind, shadcn/ui, hooks, booking flows, reports, Supabase client code, Edge Functions used by the dashboard, or realtime behavior."
---

# Poetics Dashboard Verification

## Purpose

Provide the repo-specific proof checklist for dashboard work. This skill complements `verification-before-completion`, `webapp-testing`, and `playwright-best-practices`.

## Baseline Commands

From the repo root, choose the narrowest useful set:

```sh
pnpm --filter @poetics/dashboard lint
pnpm --filter @poetics/dashboard typecheck
pnpm --filter @poetics/dashboard build
pnpm --filter @poetics/dashboard test
pnpm --filter @poetics/contracts test
```

For root-level package or shared changes, use:

```sh
pnpm lint
pnpm typecheck
pnpm test
```

## Browser Smoke Checks

Use browser or Playwright verification for user-visible dashboard changes. Good smoke targets include:

- `/app`
- `/app/timeslots`
- `/app/settings#account`
- `/app/settings#team`
- `/platform` for platform-owner flows
- Public booking routes when booking UI or availability changes

Check for:

- Page renders without console errors.
- Active organization is correct.
- Role-gated controls match the expected role.
- Loading, empty, and error states are understandable.
- Realtime status can fail without breaking durable DB-backed views.

## Edge Function And Backend-Visible Changes

If a dashboard change touches an Edge Function or migration:

1. Run the relevant dashboard checks.
2. Validate request and response shape against existing callers.
3. Verify tenant ownership and role checks, especially when service-role credentials are used.
4. Do not deploy Edge Functions unless explicitly asked or the operator confirms deployment.
5. Do not mutate production data or infrastructure unless explicitly asked.

## Realtime Verification

For pod/device realtime work:

- Confirm the private topic remains `pods:{organization_id}`.
- Confirm event names remain `telemetry` and `command`.
- Confirm durable DB state remains authoritative.
- Confirm dashboard fallback still works when live presence or telemetry is absent.

## Completion Rule

Before saying the task is complete, state exactly which checks ran and what they proved. If a check was skipped, say why and what risk remains.

## Git Policy

Do not push unless explicitly instructed. If committing is requested, inspect `git status --short` first and commit only the relevant files.