# Astra response to Fable round 1

Worktree changes only; deployment and production-data reconciliation are separate.
This log records implementation/evidence, not an independent audit verdict.

| Finding | Repair / verification |
| --- | --- |
| B1 — broadcast execution | SQL topic/extension policy restricts broadcast writes to admins/owners. Companion uses bounded/coalesced hints and executes authenticated heartbeat commands only; device control-topic broadcasts disabled. Dashboard hints omit private guest/media payloads. Included in 111 companion tests and SQL role/realtime regressions. Round 2 further versions the wire event as `command_hint` for mixed-firmware rollout. |
| B2 — permanent pairing codes | Secure enrollment migration and handler: eight uppercase hex characters, ten-minute expiry, server issuance, private hashes, bounded attempts, single-winner claim and recoverable provisioning. Nine SQL and five handler tests; native UI coordinated. |
| B3 — booking code mismatch | Allocator produces exactly six numeric characters, preserves leading zeroes, retries global unique collisions with a 64-draw bound, rolls back on exhaustion. Thirty SQL booking tests; existing scanner/email/offline numeric contract preserved. |
| B5 — assignment loss | Atomic scheduling RPCs with tenant/event and expected-revision checks. Capacity conflicts preserve the original row. Twelve SQL and twenty dashboard scheduling tests. |
| B7 — role escalation | Serialized membership/owner protection and invitation attestation in `20261013044439`; included in 95 schema tests. Historical invitations require authorized reissue/resave. |
| B8 — transient 401 unpair | One 401 preserves credentials; successful heartbeat resets the counter; three unauthorized primary polls clear pairing. Unit regressions and focused physical Quest transient/sustained-rejection runs passed. |
| M2 — pending state after dispatch | Launch/stop preflight the scoped offline queue before insertion. Automation skips pods with pending edits, preventing repeated rejected writes/toasts. Focused control/hook regressions added. |
| M3 — LAN up / WAN down | Transport failures and 502–504 responses queue only safe metadata/setup edits. Scanner falls back only to a valid cached pass; explicit 401/validation failures never use offline admission. Focused tests cover WAN failures and authorization rejection. |
| M4 — stale online labels | Liveness now requires current presence or recent heartbeat, never stored online/charging labels alone. Maintenance wrappers use explicitly configured Vault URL/key. |
| M5 — invisible command outcomes | Tenant-scoped command status provider and operational card/row messages display queued, acknowledged, failed, durable expiry and unconfirmed deadline expiry distinctly. No inferred acknowledgement. |
| M6 — shared-storage provisioning | Standard debug/release builds ignore session imports and exported control/provisioning extras. Explicit provisioning/smoke builds opt in. Release Kotlin compilation/bytecode guard inspection passed. |
| M7 — sleeping headset TTL | Delivery deadlines remain bounded. UI explains unconfirmed delivery and requires checking headset state before retrying; no delayed automatic playback after a later guest arrives. |
| M9 — venue zones | Explicit event/series configuration, clone preservation, server-clock/DST rules, public unconfigured messaging and venue-zone offline PIN validity. Existing live events need operator configuration. |
| L1 | Scheduling scoped transactionally; event/experience delete/update filters explicitly include organization. |
| L3 | Scope teardown pauses replay without recording a misleading rejection. UUIDs remain diagnostic references in the queue-review popover. |
| L4 | Heartbeat state/range/type validation rejects malformed telemetry before writes; storage errors propagate rather than returning a false success. Three Deno tests. |
| L5/L7 | New owner-only configured Vault wrappers replace embedded destinations and settings-TODO jobs. Presence gateway setting explicit. Eight hermetic cron tests. |
| L6 | Handler tests intentionally import only local source and use `--cached-only`; any new uncached dependency fails CI rather than enabling test network access. |

## Evidence boundaries for round 2

- Browser scenarios are implemented but have not executed: macOS refuses browser
  Mach registration; an existing dedicated CDP browser also could not create an
  isolated test page. No screenshots have been accepted as UI proof.
- Native PostgreSQL contention tests have not executed here. PostgreSQL/WASM
  proofs cover transactions/RLS/constraints but not independent-connection locks.
- The physical Quest has passed isolated local-backend protocol/playback/lifecycle
  checks; human stereo/comfort/subtitle review and managed fleet policy/real
  Realtime transport remain separate acceptance work.
- Staging still needs coordinated migrations, eight-character pairing firmware,
  event timezone configuration, Vault secrets, historical invitation/relation
  reconciliation, legacy checkout reconciliation, and an external payment flow.
