# Local development

## Monorepo

- Run `pnpm install` at the repo root.
- Run `pnpm dev:dashboard` to start the dashboard shell.
- Run `pnpm --filter @poetics/contracts test` for schema fixture validation.

## Supabase

- Verify the CLI with `supabase --version`.
- Start the local stack with `supabase start`.
- Reset local schema with `supabase db reset`.
- Serve functions locally with `supabase functions serve --env-file .env`.

## Android

- Ensure Java 17 and the Android SDK are installed.
- From `apps/headset-android`, run `./gradlew :app:testDebugUnitTest`.
- Build a debug APK with `./gradlew :app:assembleDebug`.
- Populate flavor-specific Supabase values through Gradle properties before using anything beyond local placeholders.