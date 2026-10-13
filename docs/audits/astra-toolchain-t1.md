# Astra response to Fable round 3 — T1 toolchain

Date: 2026-10-13. Scope: test-environment storage and reproducible Node selection.
Product, Android, SQL and Edge Function source remains unchanged in this follow-up.

## Root cause and repair

The installed Vitest 3.2.6 `populateGlobal` aliases `global.window = global` and
does not override existing Node Web Storage names. A direct environment probe on
Node 26.10.0 observed `window === globalThis`, `jsdom.window !== globalThis`, an
undefined global `localStorage`, and a functioning `jsdom.window.localStorage`.
Node's global `sessionStorage` was also present, so testing only whether
`setItem` exists would incorrectly retain process-wide storage.

`apps/dashboard/src/test/setup.ts` now binds **both** globals to the current
`globalThis.jsdom.window` stores. Two regressions assert object identity and
cross-access through the actual DOM window. No warning suppression, file-backed
Node storage, or substitute in-memory storage implementation is involved.

The pre-fix Node 26 reproduction ran five affected files: **31 failed / 4 passed**
(35 total), including the `localStorage.clear()` error. The same files plus the
two environment regressions passed **37/37** after the fix. Full Node 26 dashboard
verification subsequently passed **323**, with one explicit local-Realtime skip.

## Supported runtime and entry points

- `.nvmrc` pins **24**. Dashboard CI reads it; Supabase CI remains explicitly 24.
  Root `engines` and verification prerequisites accept **24.x or 26.x**, not an
  untested open-ended `>=22` range.
- `scripts/pnpm.mjs` executes the installed pnpm JS CLI with `process.execPath`,
  puts that Node directory first for subprocesses, and disables Corepack network
  downloads. It uses `POETICS_PNPM_CLI`, pnpm's `npm_execpath`, or a real installed
  pnpm JS symlink. Shell wrappers fail with an actionable prerequisite error.
- Root scripts and the quality gate use this runner. The gate respects the
  caller's PATH instead of prepending the user's Node 20 wrapper. The browser
  runner's Vite subprocess also uses it; that one-line invocation change has
  syntax verification only because browser execution remains blocked.
- Six toolchain tests cover the major-version policy, exact/nested Node retention,
  wrapper avoidance, normal JS-symlink discovery, fail-closed wrapper rejection,
  and exit-status propagation. They run in the baseline gate and dashboard CI.
- An actual invocation with Node **20.20.2** exits 1 immediately with the supported
  runtime instructions. The external user-level wrapper was not changed.

## Fresh verification

A cached Node **24.13.0** was discovered in the existing Playwright installation.
It was used as a standalone Node executable; no browser launched and nothing was
downloaded. This supplied a uniform runtime matching the CI major.

| Check | Runtime | Result |
| --- | --- | --- |
| `./scripts/quality_gate.sh` via repository runner | Node 24.13.0 throughout | All five stages passed: conflict scan, lint, types, 6 toolchain + 323 dashboard + 9 contract tests, production bundle; 1 opt-in Realtime skip |
| Complete `test:backend` | Node 24.13.0 for SQL/schema, Deno 2.6.8 for handlers | 80 handler + 56 transaction + 122 full-schema tests passed |
| Complete dashboard suite | Node 26.10.0 | 323 passed, 1 opt-in Realtime skip |
| Toolchain regressions | Node 24.13.0 and 26.10.0 | 6/6 on each runtime |
| Node 20 prerequisite negative check | Node 20.20.2 | Expected exit 1 before any verification stages |

No dashboard test stderr or warnings occurred in the uniform baseline or Node 26
dashboard run. Existing nonfatal npm configuration/Node module-type diagnostics
remain visible in the backend log. Native PostgreSQL and browser startup were not
retried, and Android was not rerun for this test/toolchain-only change.

Evidence directory:
`/private/var/folders/mq/rwyvv6693016c1d64fsqj15w0000gn/T/opencode/`.

- `t1-node26-before.log`, `t1-node26-after.log`
- `t1-node24-quality-gate.log`, `t1-node24-backend.log`
- `t1-node26-dashboard-full.log`, `t1-toolchain-tests.log`
- `t1-node20-rejected.log`

Actual uniform-run invocation (machine-specific installed paths):

```sh
export POETICS_PNPM_CLI=/opt/homebrew/Cellar/node@20/20.20.2/lib/node_modules/corepack/dist/pnpm.js
NODE24=/private/var/folders/mq/rwyvv6693016c1d64fsqj15w0000gn/T/opencode/e2e-venv/lib/python3.14/site-packages/playwright/driver/node
"$NODE24" scripts/pnpm.mjs verify
"$NODE24" scripts/pnpm.mjs test:backend
```

The Corepack JS file happens to reside in the Node 20 installation; it is executed
by Node **24.13.0**, as the gate's runtime header and nested-runtime regressions
confirm. The earlier `global-astra-release-gate.log` was mixed Node 20 baseline /
Node 26 backend and remains historical evidence only. Its missing-`psql` exit and
all browser, staging, configuration, data and human VR acceptance gates remain
open. The [independent narrow T1 closure review](fable-toolchain-closure.md) is now
complete: **T1 closed**, with full dashboard and toolchain suites independently
reproduced on Node 24 and Node 26 and no new code blockers. No production
certification is asserted.
