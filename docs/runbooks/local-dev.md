# Local development

## Monorepo

- Use **Node 24** (`.nvmrc`, dashboard/Supabase CI). Node 26 is also supported;
  other majors, including 20/22/25, are outside the repository verification policy.
- Run `nvm use` if using nvm, then check `node --version` before installing.
- Run `pnpm install` at the repo root.
- Run `pnpm dev:dashboard` to start the dashboard shell.
- Run `pnpm --filter @poetics/contracts test` for schema fixture validation.
- The full-schema heartbeat
  regressions import TypeScript handlers through Node's built-in type stripping.
  Install the isolated pinned dependency with
  `npm ci --prefix supabase/tests --ignore-scripts`, then run `pnpm test:backend`.
- For real dashboard browser tests, install Chromium using the pinned Playwright
  environment described in `apps/dashboard/e2e/README.md`, then `pnpm test:e2e`.
  The runner supplies an owned loopback backend and blocks outside HTTP/WebSockets.

### Verification runtime and shell wrappers

`pnpm verify` / `./scripts/quality_gate.sh` prints and validates the selected Node
and pnpm JS entry before running checks. Root commands use `scripts/pnpm.mjs` to
retain that Node executable for nested pnpm and Node commands. The gate no longer
prepends `$HOME/.local/bin` or a hardcoded Homebrew runtime to PATH. Corepack
downloads are disabled by this verification runner; install the pinned pnpm
version (`packageManager` in `package.json`) beforehand.

If a user-level `pnpm` shell wrapper forces an older Node, verification fails
early with a toolchain prerequisite error. Preserve the wrapper and invoke the
repository runner with the supported Node and the **actual installed** pnpm JS
entry (a pnpm `bin/pnpm.cjs` or Corepack's `bin.pnpm` entry from its package.json):

```sh
export POETICS_PNPM_CLI=/absolute/path/to/installed/pnpm/bin/pnpm.cjs
/absolute/path/to/node24 scripts/pnpm.mjs verify
/absolute/path/to/node24 scripts/pnpm.mjs test:backend
```

Ordinary pnpm JS symlinks and `npm_execpath` supplied by pnpm scripts are discovered
automatically. Shell wrappers are never evaluated to choose a runtime. Supplying
`POETICS_PNPM_CLI` also supports direct `./scripts/quality_gate.sh` once the intended
Node directory is first on PATH. All runtime/CLI paths are printed in the gate log.

Dashboard tests bind `localStorage` and `sessionStorage` to the current
`globalThis.jsdom.window`. Vitest's `window` alias points at the Node global and
cannot repair Node >=25 Web Storage shadowing by itself. No warning suppression
or file-backed Node storage is used.

## Supabase

- Verify the CLI with `supabase --version`.
- Start the local stack with `supabase start`.
- Historical migrations include production data imports. Do not run an unreviewed
  full reset for automated tests. Use synthetic fixtures in `supabase/tests/`;
  see `supabase/tests/BOOKING_BACKEND.md` for schema and race-test proof boundaries.
- Serve functions only with a reviewed local-only environment file, for example
  `supabase functions serve --env-file .env.test.local`. Its backend URL and keys
  must belong to the local stack. Never pass a production environment file to a
  local function runner; service-role requests would still mutate its cloud URL.

## Android

- Ensure Java 17 and the Android SDK are installed.
- From `apps/headset-android`, run `./gradlew :app:testDebugUnitTest`.
- Build a debug APK with `./gradlew :app:assembleDebug`.
- Use the isolated `localSmoke` build type for device automation. Never use the
  installed production companion's pairing token for tests.
