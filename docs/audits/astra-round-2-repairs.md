# Astra response to Fable round 2

Round 2 confirmed the first audit's blockers closed, then identified mixed-version
wire compatibility, missing settings writes, and several targeted integration gaps.

| Finding | Action |
| --- | --- |
| C1 | Dashboard emits `command_hint`, never legacy executable `command`. Actual wire test asserts the event name and exclusion of private payloads. Companion now subscribes to exactly `command_hint`; old firmware ignores the new event and retains durable polling. Native authorization tests cover legacy-event rejection. |
| C2 | New settings/publication migration restores admin/owner settings upsert/delete with tenant RLS; station managers remain read-only. Fourteen new settings/publication regressions; full schema suite, including heartbeat SQL regressions, 122 passed. |
| C3 | Heartbeat normalizes stale/foreign experience IDs, retries deletion races with null references and drains authoritative commands independently of telemetry persistence. Twelve new handler/repository tests and five real SQL regressions passed, including STOP delivery through a telemetry failure. |
| C4 | Freshness permits up to 120 seconds of forward server clock skew; arbitrary future timestamps remain invalid. Regression tests cover small skew and out-of-bound timestamps. |
| C5 | Operational pod/device/telemetry/command/setup tables are added idempotently to `supabase_realtime`; catalog membership verified. Live WSS delivery remains a staging gate. |
| C6/C7 | Bounded prefix buckets limit anonymous attempts without consuming valid-enrollment mint budgets; eligible claims additionally use code/org/platform budgets. Reissues reuse pending enrollments; replacements retire old rows and exclude them operationally while preserving history. Fourteen SQL and six handler tests passed. Distributed HTTP/prefix floods still require trusted edge protection; no DoS-proof claim. |
| C8 | Accepted, explicit capacity boundary of the existing six-digit manual-code contract: at most 1,000,000 retained numeric codes globally. Allocation is bounded and fails atomically/retriably when no code can be allocated. Expanding or recycling this namespace requires a deliberate cross-client/data-retention migration; no claim of unlimited booking capacity is made. |
| C9 | Station scheduling/pod editing controls now match server permissions, including stale central-mode state and direct URLs. Check-in/setup actions remain available. Fourteen new role-rendering regressions plus related tests passed. |
| C10 | Native `MediaFiles` validates main/intro/fallback/immersive/subtitle/discovery paths and rejects escaping symlinks. Native stream reports 118 companion JVM tests and isolated Quest checks: four invalid main paths plus one invalid intro rejected, Greek basename playback advanced and stopped. See `../quest-verification.md` for artifacts and limits. |
| C11 | Command polling now backs off to 30 seconds when no unexpired command is queued; active deliveries poll every five seconds. Local issuance and realtime changes still invalidate immediately. |

The host/browser/native-PostgreSQL, managed Realtime/Auth/Stripe, data-reconciliation,
configuration and physical visual-acceptance gates in Fable round 2 remain unverified.
This response is implementation tracking, not production certification.

## Final integration evidence — 2026-10-13

- `./scripts/quality_gate.sh`: all five stages passed; **321 dashboard tests +
  9 contract tests**, with one explicitly opt-in local-Realtime test skipped.
- Complete `pnpm test:backend`: **80 Deno handler tests + 56 PostgreSQL/WASM
  transaction tests + 122 full-schema tests**, all passed. The latter includes
  five regressions executing the actual heartbeat/ack handlers against SQL.
- Requested `pnpm verify:release` with local Android SDK and loopback PostgreSQL
  URL: baseline, Android (**118 companion + 56 kiosk**), and backend stages passed.
  Exit 1 at `psql is not installed`; browser stage not reached. No browser or
  native-database setup retries were attempted.
- **12 Python fixture/protocol/network-guard tests** passed. Retired-device
  `is.null` filtering is exercised through localhost HTTP; the protocol fixture
  uses the actual `command_hint` shape. Static E2E fixes select an experience
  before Play, wait for persisted idle intent, assert hint payload privacy/reject
  legacy events, and enter station UI through an allowed route. The eight browser
  scenarios remain unexecuted; Python syntax and fixture checks are not UI proof.
- Conflict scanning and `git diff --check` passed. No production writes,
  deployments, commits or pushes were performed.

Logs live in
`/private/var/folders/mq/rwyvv6693016c1d64fsqj15w0000gn/T/opencode/`:
`global-astra-release-gate.log`, `round-two-integration-baseline.log`,
`round-two-integration-backend-current-node.log`, and
`round-two-integration-python-final.log`.

Toolchain clarification: that release run was mixed-runtime. The user-level
`pnpm` wrapper forced **Node 20.20.2 for the baseline**, while the temporary outer
wrapper used **Node 26.10.0 for backend JavaScript**, resolving the latter's
`ERR_UNKNOWN_FILE_EXTENSION` on handler `.ts` imports. It did not prove a uniform
Node 26 baseline. Nonfatal Gradle FSEvents/npm configuration/Node module-type
diagnostics remain visible in the successful component-stage logs.

[Fable round 3](fable-round-3.md) subsequently confirmed no remaining code blockers
in its audited scope, C1–C11 closed with C8 accepted, and identified T1's Node >=25
JSDOM storage shadowing. The narrow toolchain follow-up and fresh uniform-runtime
evidence are tracked in [astra-toolchain-t1.md](astra-toolchain-t1.md).
