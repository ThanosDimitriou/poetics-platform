# Migration from Lovable

## What Lovable used to own

- Vite dashboard scaffolding and package wiring
- Generated deployment assumptions and repo structure
- Tight coupling between dashboard project shape and hosted editing workflow

## What this repo now owns

- pnpm workspace layout
- Dashboard package, shared contracts, Supabase CLI layout, CI workflows, and Android source tree
- Local build and test commands
- Controlled migration path for schema, functions, and device client

## What still stays in Supabase

- Postgres data model
- Realtime private channels
- Auth identities for dashboard users and device machine users
- Storage buckets and signed URL generation

## Cutover steps

1. Finish porting dashboard feature modules from `poetics-pods` into `apps/dashboard`.
2. Move migrations and functions into this repo and validate them against a local Supabase stack.
3. Point staging dashboard and headset builds at staging Supabase.
4. Verify pairing, heartbeat, command queue, kiosk, and Realtime in staging.
5. Cut production only after staging parity is confirmed.

## Staging and production plan

- Promote schema and function changes through reviewed migrations.
- Keep dashboard and headset artifacts versioned independently.
- Avoid direct production edits from the Supabase dashboard where possible.

## Re-pair implications

- If the Supabase project changes, headsets need to re-pair because device machine users and Realtime tokens are project-specific.