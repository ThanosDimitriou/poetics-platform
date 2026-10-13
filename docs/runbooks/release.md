# Release

## Verification before promotion

- Run `pnpm verify:release` after installing the backend/browser prerequisites in
  `local-dev.md`. The command fails if Android, backend or real-browser checks fail.
- Run native PostgreSQL contention tests from `supabase/tests/BOOKING_BACKEND.md`;
  PGlite's single connection does not replace this check.
- Review `docs/production-readiness.md`, the latest independent audit, browser
  screenshots/console evidence, and `docs/quest-verification.md` when available.
- A browser startup failure or missing database runtime is a release blocker,
  not a skipped successful test. No command in this workflow authorizes a Git push
  or production deployment.

## Dashboard release

- Run `pnpm --filter @poetics/dashboard build`.
- Promote environment variables for the target environment.
- Deploy the built dashboard through the chosen hosting path once CI is green.

## Supabase release

- Review migrations and functions.
- Run local validation first.
- Apply migrations and deploy functions to staging before production.
- Do not auto-deploy to production in this first pass.
- Apply `20261013041627_atomic_booking_allocation.sql` before deploying the updated
  booking/checkout/verification/webhook functions. Set `BOOKING_APP_URL` to the
  trusted HTTPS dashboard origin and confirm Stripe signature-secret configuration.
- Reconcile or drain preexisting checkout sessions before switching to the new
  payment-intent binding. Review all operational constraints in
  `supabase/tests/BOOKING_BACKEND.md`, including late-payment reconciliation.
- Apply all reviewed October hardening migrations in order, including tenant
  constraints, role/invitation authority, secure pairing and atomic scheduling.
  Upgrade the companion and dashboard together with eight-character pairing;
  old unexpired-looking six-digit codes are not secure enrollments.
- Coordinate the restricted Realtime policy with firmware that treats broadcasts
  as hints and uses HTTP telemetry. Existing pending invitations require authorized
  reissue/resave before they can grant membership.
- Configure the target environment's Vault URL/key as documented in
  [cron-vault.md](cron-vault.md), then verify email and presence jobs in staging.
- Explicitly configure every live event's venue time zone. Audit historical
  cross-tenant/null-org references before validating the new `NOT VALID` constraints.

## Android release

- Build debug with `./gradlew :app:assembleDebug`.
- Build release with `./gradlew :app:assembleRelease` after release signing is configured explicitly.
- Keep signing keys out of source control.

## Rollback notes

- Dashboard rollback is a deploy rollback.
- Supabase rollback requires explicit migration strategy; avoid destructive migrations without a clear reverse path.
- Android rollback is an older signed APK or staged device update path.
