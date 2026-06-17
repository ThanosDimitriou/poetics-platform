# GitHub Actions notes

The first-pass workflows live in `.github/workflows` so the repo is immediately runnable.

- `dashboard-ci.yml` validates lint, typecheck, test, and build for the dashboard.
- `contracts-ci.yml` validates Zod fixtures and typechecking.
- `android-ci.yml` runs unit tests and debug assembly.
- `supabase-ci.yml` checks CLI presence and the expected file layout without deploying anything.