---
name: poetics-dashboard-multitenancy-guard
description: "Poetics dashboard tenant isolation guard. Use when touching organization_id, RLS, roles, platform_owner, organization switching, setup requests, invitations, settings, reports, bookings, pods, devices, Supabase queries, Edge Functions, or migrations that affect dashboard-visible data."
---

# Poetics Dashboard Multitenancy Guard

## Purpose

Protect tenant boundaries in the Poetics dashboard. This skill complements the published `supabase` and `supabase-postgres-best-practices` skills with Poetics-specific authorization rules.

## Required Reading

Before making or reviewing changes, read the relevant subset:

- `AGENTS.md`
- `docs/PROJECT_STATE.md`
- `apps/dashboard/src/hooks/useOrganization.tsx`
- `apps/dashboard/src/hooks/useAuth.ts`
- `apps/dashboard/src/pages/PlatformDashboard.tsx`
- Affected dashboard hooks/components under `apps/dashboard/src/hooks` and `apps/dashboard/src/components`
- Affected migrations under `supabase/migrations`
- Affected Edge Functions under `supabase/functions`

## Non-Negotiable Invariants

- Tenant-owned rows must carry and preserve `organization_id`.
- Dashboard queries should explicitly filter by `organization_id` when the table is tenant-owned, even when RLS should also protect it.
- Inserts, updates, and deletes must not let a client accidentally choose or mutate another tenant's `organization_id`.
- `platform_owner` is a hidden virtual `super_admin` across orgs. Do not create visible `organization_members` rows to "fix" platform-owner access unless explicitly asked.
- Role gates must use application role context and backend authorization, not CSS-only hiding.
- Public booking flows are token-scoped. They must validate the token's event and organization instead of trusting dashboard active-org state.
- Reports and aggregate queries are high risk. Check every join, filter, and aggregation for tenant leakage.
- Edge Functions using service-role credentials bypass RLS and must perform explicit ownership and role validation in code.
- Realtime dashboard topics must remain private `pods:{organization_id}` channels.

## Review Procedure

1. Identify every table, function, hook, route, and component touched by the change.
2. Classify each data path as tenant-owned, platform-owner-only, public token-scoped, or device-token-scoped.
3. For tenant-owned dashboard data, verify app queries include `organization_id` filters and mutations preserve `organization_id`.
4. For migrations, verify RLS is enabled on exposed tables and policies include real ownership predicates, not only `TO authenticated`.
5. For Edge Functions, verify service-role use is justified and each request proves both identity and tenant ownership before reading or mutating tenant data.
6. For platform-owner flows, verify hidden access semantics are preserved and visible membership rows are not introduced casually.
7. For public booking flows, verify the booking token resolves the event and organization, and all subsequent experience, pod, reservation, and payment operations stay within that organization.
8. State the tenant-safety proof in the final answer: what identifies the tenant, where it is checked, and what validation was run.

## Common Failure Modes

- Reading all rows and relying on client-side filtering.
- Missing `organization_id` filters on reports, availability, event pods, event experiences, or device queries.
- Updating a row by `id` only when the caller also knows `organization_id`.
- Using service-role functions as a shortcut for permission errors.
- Treating `platform_owner` as an ordinary `organization_members.role`.
- Assuming public booking pages have an authenticated dashboard org context.

## Verification

Use the repo-specific verification skill for commands. At minimum, run the affected dashboard checks and inspect any changed SQL or Edge Function path for tenant scope before claiming the work is complete.