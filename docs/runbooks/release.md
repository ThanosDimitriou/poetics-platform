# Release

## Dashboard release

- Run `pnpm --filter @poetics/dashboard build`.
- Promote environment variables for the target environment.
- Deploy the built dashboard through the chosen hosting path once CI is green.

## Supabase release

- Review migrations and functions.
- Run local validation first.
- Apply migrations and deploy functions to staging before production.
- Do not auto-deploy to production in this first pass.

## Android release

- Build debug with `./gradlew :app:assembleDebug`.
- Build release with `./gradlew :app:assembleRelease` after release signing is configured explicitly.
- Keep signing keys out of source control.

## Rollback notes

- Dashboard rollback is a deploy rollback.
- Supabase rollback requires explicit migration strategy; avoid destructive migrations without a clear reverse path.
- Android rollback is an older signed APK or staged device update path.