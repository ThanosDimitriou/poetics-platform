# Fable 5.1 Max — T1 toolchain closure review (narrow scope)

Date: 2026-10-13. Tool-clock window: `date` at start 09:22:20 EEST; last reproduction
(`fable-t1-node24-dashboard.log`) completed before 09:26:48 EEST. Scope is **only**
round-3 finding T1 (Node ≥ 25 Web Storage globals shadowing jsdom in the dashboard test
environment, and reproducible Node selection). Product, Android, SQL and Edge Function
sources are unchanged since round 3 (verified: files modified after 09:14 are limited to
`.nvmrc`, `package.json`, `scripts/pnpm.mjs`, `scripts/node-runtime.mjs`,
`scripts/node-toolchain.test.mjs`, `scripts/quality_gate.sh`, `scripts/run_e2e_suite.py`
(one Popen line), `apps/dashboard/src/test/setup.ts`,
`apps/dashboard/src/test/browser-storage-environment.test.ts`,
`.github/workflows/dashboard-ci.yml`, and docs). Prior reports are preserved.

## 1. Verdict on T1

**T1 closed.** The root cause is fixed at the environment seam, the fix fails loudly
rather than silently when its precondition is absent, the Node policy is explicit and
enforced before any verification stage, and the user-level shell wrapper was neither
modified nor executed. Reproduced independently below.

Qualified overall code verdict (carrying the round-3 scope, not a new full audit): **no
remaining code blockers in the audited scope**; **not production ready** because the
external release gates from `fable-round-3.md` §5 remain open (native PostgreSQL
contention run, real-browser suite, staging Stripe/GoTrue/Realtime transport, data
reconciliation, configuration, Quest visual acceptance). No production readiness is
asserted. No new code blocker was introduced by the T1 repair.

## 2. What I verified in code

| Area | File:lines | Finding |
| --- | --- | --- |
| Storage binding | `apps/dashboard/src/test/setup.ts:4-14` | Both `localStorage` and `sessionStorage` on `globalThis` are redefined as configurable getters returning the **current JSDOM window's** stores (`globalThis.jsdom.window`), per test file. Vitest 3.2.6 aliases `window === globalThis`, so `window.localStorage` resolves through the same getter. No in-memory substitute, no `--localstorage-file`, no warning suppression. If `globalThis.jsdom` were absent (e.g. a future Vitest), setup throws and every file fails loudly — fail-closed, not quiet. |
| Storage regression | `src/test/browser-storage-environment.test.ts` | Asserts object identity with `jsdom.window.<store>` and cross-access through the real DOM window for both stores. Meaningful under Node ≥ 25 (where the global would otherwise be Node's), tautological-but-harmless under Node 24. |
| Runtime policy | `scripts/node-runtime.mjs` | Accepts majors 24 and 26 only; 20/22/25/27 rejected with an actionable message. Matches `package.json` `engines` `^24.0.0 || ^26.0.0` and `.nvmrc` = `24`. Deliberately not open-ended. |
| Runner | `scripts/pnpm.mjs` | Resolves the pnpm **JS entry** from `POETICS_PNPM_CLI`, pnpm-supplied `npm_execpath`, or a PATH symlink; `realpathSync` + basename/extension check rejects shell wrappers **without executing them**; spawns the entry with `process.execPath`, prepends that Node's directory to `PATH` for nested `node` calls, sets `COREPACK_ENABLE_NETWORK=0`, propagates exit status (`status ?? 1`). `--check-runtime` prints the runtime and CLI path. |
| Toolchain regressions | `scripts/node-toolchain.test.mjs` | Six tests: policy matrix; exact Node retained for pnpm **and nested `node`** even when a wrong `node` is first on PATH; `npm_execpath` preferred over a PATH wrapper; symlinked JS entry discovered; shell wrapper rejected with empty stdout and exit 1; exit status propagated. Fixtures are POSIX (`#!/bin/sh`), temp-dir scoped, cleaned up. |
| Gate | `scripts/quality_gate.sh` (diff) | No longer prepends `$HOME/.local/bin` or a hardcoded Homebrew Node 20 path; runs `node scripts/pnpm.mjs --check-runtime` under `set -e` so an unsupported runtime aborts before any stage; defines `pnpm()` as a shell function routing to the runner so every stage uses the selected Node. Root `test`/`test:backend` scripts also run `--check-runtime`; root `test` runs the toolchain tests. |
| CI | `.github/workflows/dashboard-ci.yml:39-51` | `node-version-file: .nvmrc` (24), runs `node --test scripts/node-toolchain.test.mjs` before lint/typecheck/test/build; path filters include the runner files and `.nvmrc`. Contracts and Supabase CI remain on Node 24. |
| E2E runner | `scripts/run_e2e_suite.py` (diff) | Vite subprocess now goes through `node scripts/pnpm.mjs …`; `python3 -m py_compile` passes. Browser execution remains blocked (not retried, per instruction). |
| Docs | `docs/runbooks/local-dev.md:5-40`, `docs/audits/astra-toolchain-t1.md` | Node 24/26 prerequisite, wrapper guidance, and the exact uniform-run invocation are documented; the earlier mixed Node 20/26 gate log is marked historical. |

Portability notes (non-blocking, no repair required): the runner supports JS-entry
pnpm installations only (npm/Corepack); a standalone pnpm binary is rejected and the
user must point `POETICS_PNPM_CLI` at a JS entry. Fixtures and `X_OK` checks assume
POSIX; the project targets macOS/Linux CI. Node 25/27 are rejected by design and the
matrix must be revisited for the next LTS.

## 3. Independent reproductions (this review; hermetic, no browser/native PG/production/git)

| Check | Runtime | Result |
| --- | --- | --- |
| Dashboard full suite (`vitest run`, local binary) | Node **26.10.0** (`/opt/homebrew/bin/node`) | **323 passed, 1 opt-in skip, exit 0** — the same suite subset that failed 28/38 in round 3 under Node 26 now passes; the six affected/added files pass 40/40 |
| Dashboard full suite | cached Node **24.13.0** (Playwright driver binary, no download, no browser) | **323 passed, 1 opt-in skip, exit 0** |
| `node --test scripts/node-toolchain.test.mjs` | Node 24.13.0 and Node 26.10.0 | 6/6 on each |
| `scripts/pnpm.mjs --check-runtime` | Node 20.20.2 | exit 1, "Node 20.20.2 is unsupported…" — before any stage |
| `scripts/pnpm.mjs --check-runtime` with the user's PATH | Node 24.13.0 | exit 1, "Cannot run pnpm JS entry from ~/.local/bin/pnpm… shell wrappers are not executed" — wrapper rejected, not run, not modified |

Evidence written by this review: `…/opencode/fable-t1-node26-dashboard.log`,
`…/opencode/fable-t1-node24-dashboard.log`. Astra's logs were read and are consistent
with the above (`t1-node24-quality-gate.log` header shows Node 24.13.0 with the Corepack
pnpm.js entry executed by that Node; 6 toolchain + 323 dashboard + 9 contracts; gate
passed; `t1-node24-backend.log` 80/56/122; `t1-node26-before.log` 31 failed / 4 passed;
`t1-node26-after.log` 37/37; `t1-node20-rejected.log` prerequisite failure).

Not rerun here: Android (unchanged since round 3; 118 companion + 56 kiosk stand),
backend suites (reproduced in round 3 under Node 26; Astra's Node 24 run read),
browser and native PostgreSQL (circuit-broken, not retried).

## 4. Status for handoff

- **T1: closed.** Correct at the environment seam, explicit runtime policy, reproducible
  invocation, no quiet suppression, user wrapper preserved and refused safely.
- **Code blockers:** none in the round-3 scope; none introduced by this repair.
- **Accepted trade-offs:** unchanged from `fable-round-3.md` §4.
- **External release gates:** unchanged and still open — `fable-round-3.md` §5 items
  1–10. The release remains blocked on that evidence; this document certifies nothing
  beyond the toolchain repair and the hermetic reproductions listed above.
