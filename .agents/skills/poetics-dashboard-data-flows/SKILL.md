---
name: poetics-dashboard-data-flows
description: "Poetics dashboard data-flow workflow. Use when changing React Query hooks, Supabase client queries, realtime dashboard state, pod/device commands, timeslots, bookings, reports, settings, events, experiences, cache invalidation, or dashboard mutations."
---

# Poetics Dashboard Data Flows

## Purpose

Keep dashboard data behavior correct across React hooks, Supabase, realtime fast paths, and durable database state. This skill complements `vercel-react-best-practices`, `vercel-composition-patterns`, `supabase`, and the Poetics multitenancy guard.

## Required Reading

Read only what is relevant to the task:

- `docs/PROJECT_STATE.md`
- `docs/dashboard-realtime-expectations.md` for live pod/device work
- `apps/dashboard/src/hooks/useOrganization.tsx`
- `apps/dashboard/src/hooks/usePodLiveChannel.ts`
- `apps/dashboard/src/hooks/usePodDevices.ts`
- `apps/dashboard/src/hooks/usePodControlActions.ts`
- `apps/dashboard/src/lib/deviceCommands.ts`
- `apps/dashboard/src/hooks/useTimeslots.ts`
- `apps/dashboard/src/lib/bookingAvailability.ts`
- `apps/dashboard/src/pages/BookingPage.tsx`
- Affected hooks under `apps/dashboard/src/hooks`
- Affected Edge Functions under `supabase/functions`

## Dashboard Data Model

- Durable DB state is authoritative.
- Supabase Realtime is a fast path for presence, telemetry, and command broadcast, not a correctness dependency.
- Dashboard hooks should degrade gracefully to DB-backed state when realtime is unavailable.
- React Query cache invalidation should be explicit after mutations that affect shared views.
- Commands to devices must be inserted durably before any best-effort broadcast.
- Booking availability is derived from events, event experiences, event pods, assignments, blocked slots, current client local time, and payment state.

## Procedure

1. Locate the source of truth for the data: DB table, Edge Function, hook, or realtime external store.
2. Determine whether the operation is read-only, optimistic UI, mutation, realtime fast path, or public booking flow.
3. Apply the multitenancy guard before changing any query or mutation.
4. Prefer existing hooks and shared helpers over new ad hoc Supabase calls.
5. For React Query mutations, decide which query keys must be invalidated or patched and document why.
6. For realtime state, preserve fallback behavior. Do not make playback, pod status, or booking correctness depend on live channel success.
7. For booking flows, trace the entire path: token, event, experience, pods, availability, reservation, assignment, customer booking, payment, email.
8. Add or update focused tests when logic changes, especially for capacity math, time filtering, mutation behavior, or fallback behavior.

## Red Flags

- New Supabase calls inside components when a hook already exists.
- Mutations without cache invalidation or local state reconciliation.
- Realtime-only state used as durable truth.
- Queries that do not include active org context where available.
- Booking code that trusts browser time without sending or validating `client_local_time` / `client_local_date`.
- Command broadcast without a durable command row.

## Verification

Use the dashboard verification skill. For data-flow changes, prefer targeted unit tests plus `pnpm --filter @poetics/dashboard typecheck` and relevant browser smoke checks.