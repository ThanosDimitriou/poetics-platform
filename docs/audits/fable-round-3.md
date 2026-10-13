# Fable 5.1 Max audit — Round 3 (independent closure review)

Date: 2026-10-13. Review window per tool clock: started 09:03:34 EEST; last reproduced
artefact (Android JUnit XML) written 09:12 EEST. Tree quiescent on `main` at `f459922`
plus 213 uncommitted paths (seven new migrations through
`20261013054622_restore_settings_writes_and_operational_publication.sql`). Inputs:
`docs/audits/astra-round-2-repairs.md`, `docs/production-readiness.md`,
`docs/quest-verification.md`, `…/opencode/global-astra-release-gate.log`,
`…/opencode/round-two-integration-python-final.log`, and the current code. Rounds 1
and 2 are preserved unchanged.

Independent reproductions performed here (hermetic; no network, no production, no git,
no source edits):

| Suite | Toolchain used | Result |
| --- | --- | --- |
| `supabase/tests` `test:schema` (PGlite, full migration chain) | Node 26.10.0 | 122/122 pass |
| `supabase/tests` `test:sql` | Node 26.10.0 | 56/56 pass |
| `supabase/tests` `test:handlers` (Deno) | Deno 2.6.8 | 80/80 pass |
| `apps/dashboard` full vitest | Node 20.20.2 | 321 pass, 1 opt-in skip (matches gate log) |
| Companion JVM, targeted: `RealtimeCommandAuthorizationTest`, `MediaFilesTest`, `service.*` | Gradle `--offline`, Java 17 | 24/24 pass (JUnit XML 09:12) |

Everything else below is from reading code.

## 1. Verdict

- **No remaining code blockers within the audited scope.** C1–C5 are closed with
  negative guards that I verified in code and, where hermetic, re-ran. C6, C7, C9,
  C10, C11 are closed; C8 is an explicitly accepted bounded trade-off (§4).
- **Not production ready**, solely because the external proofs listed in §5 have not
  been produced (native PostgreSQL contention, real-browser suite, staging
  Stripe/GoTrue/Realtime transport, physical visual acceptance, data reconciliation,
  configuration). This is a qualified statement about code and hermetic tests, not a
  certification.
- One new toolchain hazard (T1, §3) affects local reproduction only; it does not
  change the verdict.

## 2. Closure verification (round-2 findings)

| # | Status | What I verified |
| --- | --- | --- |
| C1 hint/event collision | **Closed** | Dashboard emits only `command_hint` (`hooks/usePodLiveChannel.ts:409`; no `event: 'command'` anywhere outside tests). Wire test exercises the actual `channel.send` and asserts the name, the exclusion of legacy `command`, and no private payload (`src/test/command-hint.test.ts:24-27`). Firmware subscribes to exactly `command_hint` and extracts only `device_id` into a payload-less `CommandHint` (`realtime/CommandHintWire.kt:13-24`, `RealtimeChannelProvider.kt:175-177`); `RealtimeManager.kt:315-325` only calls `requestCommandPoll()`. Negative guards: `RealtimeCommandAuthorizationTest` — forged broadcast cannot launch/ack nor poison later durable delivery; other-device hint cannot poll; legacy/malformed events ignored (4/4 reproduced). Fleet firmware (HEAD) subscribes to `command` and therefore ignores `command_hint`, keeping its durable poll path; its `HeartbeatResponse` uses `ignoreUnknownKeys` so the new response fields are harmless. |
| C2 settings writes | **Closed** | `20261013054622…sql:4-21` grants INSERT/UPDATE/DELETE and adds admin-or-above tenant policies on `app_settings`; station managers remain read-only. Covered by `schema-settings-publication.test.mjs` (in the 122 reproduced). |
| C3 heartbeat drain vs telemetry FK | **Closed** | `device-heartbeat/handler.ts:24-77`: experience id normalised to lowercase, verified in-tenant (`repository.ts:22-28`), coerced to null when absent; `23503` race retried once with the reference cleared for both telemetry and device rows; command read runs in parallel and is authoritative — its failure returns 503 (`:98-111`), telemetry failure degrades to `telemetry_persisted:false` with a sanitised enum. `schema-heartbeat.test.mjs` executes the real handler against SQL (STOP delivered through telemetry failure). |
| C4 clock skew | **Closed** | `lib/deviceFreshness.ts:1-10`: ≤120 s forward skew tolerated, far-future stamps rejected; tests `device-freshness.test.ts:14-19`. |
| C5 publication | **Closed** | `20261013054622…sql:27-42` adds `pods`, `pod_devices`, `pod_device_telemetry`, `pod_device_commands`, `setup_requests` idempotently and fails loudly if the publication is absent. Live WSS delivery remains a staging gate. |
| C6 pairing budget DoS | **Closed as bounded** | `20261013044529…sql:135-166`: format check before any budget; 256 fixed 2-hex prefix buckets at 8/min for anonymous probes; per-code 5/min, per-org 20/min, global 60/min only for eligible claims; rejected codes never consume mint budgets. Residual: ~2,048 well-formed probes/min across all prefixes still exhaust every bucket — documented as requiring edge/WAF protection (§4). |
| C7 orphan rows | **Closed** | Reissue reuses pending enrollments (`:91-110`); successful replacement retires the previous row with `retired_at`/`replaced_by_device_id` and clears its token (`:209-214`; NULL `pairing_pod_id` cannot match other spares). Dashboard/device queries filter `is('retired_at', null)` (`hooks/usePodDevices.ts:56`, `lib/deviceCommands.ts`, `DevicesPage.tsx:133`, `DeviceManagement.tsx:117`). |
| C9 station UI | **Closed** | `pages/Dashboard.tsx:63-68`: role is authority; a stale central-mode preference is coerced to station for non-admins; `canEdit` propagated to `TimeslotView`, `FloorMapView`, `PodDetailSheet`; `desktop-station-permissions.test.tsx` (in the 321 reproduced). Server RLS remains authoritative. |
| C10 media paths | **Closed** | `playback/MediaFiles.kt`: rejects blank/`.`/`..`, separators and ISO control characters, and symlink escapes via canonical parent check; applied to main/intro/fallback/immersive/subtitle paths (`PlaybackManager.kt:91,116-120,138,166,231`, `SubtitleResolver.kt:92,119,137`, `ImmersivePlaybackActivity.kt:276,329`). `MediaFilesTest` 6/6 reproduced. |
| C11 polling load | **Closed** | `hooks/useCommandOutcomes.tsx:44-46`: 5 s only while an unexpired queued command exists, else 30 s; realtime/local issuance still invalidate. |
| C8 code namespace | **Accepted trade-off** | 1,000,000 retained numeric codes platform-wide, bounded 64-draw allocation failing atomically with retriable `54000` (`20261013041627…sql:184-194,337-357`). No unlimited-capacity claim is made. |

Round-1 closures (B1/B2/B3/B5/B7/B8, M2–M7/M9) re-confirmed unchanged except where
superseded above; the role/realtime, pairing, scheduling and cron migrations are
covered by the reproduced schema suite.

## 3. New findings this round

**T1 — Toolchain: Node ≥ 25 breaks the dashboard test environment (local reproduction only)**

- Reproduced: the same five dashboard test files pass 38/38 under Node 20.20.2 and
  fail 28/38 under Node 26.10.0 with `TypeError: Cannot read properties of undefined
  (reading 'clear')` at `localStorage.clear()` (`src/test/device-command-delivery.test.ts:31`).
  Cause: Node ≥ 25 ships a built-in `localStorage` global (undefined without
  `--localstorage-file`) that vitest's jsdom environment does not override.
- CI pins Node 24 and the gate log ran under the Node 20 wrapper, so recorded results
  are valid. Risk is only to local verification with the Node 26 wrapper that the
  backend TS-import workaround introduced. Recommend `engines`/`.nvmrc` and a guard in
  `src/test/setup.ts` that installs `window.localStorage` when the global lacks
  `setItem`. Not a product defect; not a blocker.

**K1 — Kiosk autoplay is fail-closed on venue-zone configuration (trade-off/config)**

- `device-heartbeat/kiosk.ts:131-139,180-183`: an assignment on the pod whose event
  has no `time_zone` (or overlapping live assignments) throws inside the loop, and the
  catch disables kiosk resolution entirely — including the staged fallback. Behaviour
  is deliberate and safe, but it means kiosk pods with scheduled assignments do not
  autoplay until every active event's zone is configured. Listed under §5 as an
  operator configuration gate; an optional refinement is to skip unconfigured events
  and fall through to the staged target.

No security hole, tenant-isolation regression, or executable-path regression was found
in the round-2/3 diff. Specific negative guards checked beyond the table: device JWTs
cannot broadcast (`20261013044439…sql:190-202`, `schema-authority.test.mjs:238-293`);
`begin_device_pairing` validates format before touching any budget; heartbeat command
read is scoped by device and organisation (`repository.ts:40-48`); `app_settings`
policies carry tenant predicates; `MediaFiles.resolve` returns null for traversal
without touching the filesystem.

## 4. Accepted, bounded trade-offs (not defects)

1. Pairing probe ceiling: well-formed floods across all 256 prefixes can exhaust the
   anonymous buckets (≈2,048/min); edge/WAF rate limiting is a deployment requirement.
2. Six-digit code capacity: 1,000,000 retained codes platform-wide, atomic bounded
   exhaustion (C8).
3. Command TTL 45 s with unconfirmed-deadline labelling instead of delayed playback.
4. Launch intent is cleared only on fresh device confirmation; an offline headset's
   phantom persists until an operator acts.
5. Old fleet firmware under the new policy loses the realtime fast path (its telemetry
   broadcasts are denied and it ignores `command_hint`) and continues on authenticated
   polling until updated.
6. Kiosk fail-closed on unconfigured zones or overlapping assignments (K1).
7. Heartbeat degraded-telemetry state is reported to the backend but not surfaced on
   the headset UI.

## 5. External verification, configuration and rollout gates (release-blocking, not code)

1. Native PostgreSQL contention (`supabase/tests/booking-races.py`): still not executed
   (`psql` absent; Colima uid 501). Requires a green CI run or Linux host run.
2. Real-browser suite: eight scenarios never executed (Chromium Mach registration
   abort; CDP `newPage` failure). Python fixture/guard tests (12) are not UI proof.
3. Staging rehearsal on production-shaped data: apply the seven `20261013*`
   migrations in order; audit rows the `NOT VALID` constraints would reject; confirm
   `realtime.messages` policies and publication membership on the managed schema;
   confirm the `supabase_realtime` publication exists before `054622`.
4. Rollout order: SQL + Edge Functions first (with `config.toml` `verify_jwt`), then
   firmware (8-hex pairing, `command_hint`), then dashboard. New firmware cannot pair
   against the old `pair-device`; old firmware cannot pair against the new one. No
   backend-visible companion version exists to confirm fleet completion.
5. Historical invitations (`role_authorized_by IS NULL`) must be reissued before
   claim/accept flows succeed.
6. GoTrue must honour `auth.admin.createUser({ id })` on the target project
   (`pair-device/provision-session.ts:26`); pairing fails closed otherwise.
7. Vault secrets `cron_supabase_url` / `cron_service_role_key`; wrappers no-op silently
   when unset.
8. Booking: per-event `time_zone` (public booking, offline PIN cache and kiosk
   autoplay all depend on it); `BOOKING_APP_URL`; drain/reconcile pre-existing Stripe
   checkouts; one real Stripe test-mode book→pay→verify→webhook→check-in cycle.
9. Edge/WAF rate limiting in front of `pair-device` (trade-off 1).
10. Quest acceptance: stereo/180°/LR/TB visual correctness, subtitle readability,
    comfort, device-owner lock task, cloud Realtime auth refresh, endurance
    (`docs/quest-verification.md` limits).

## 6. Evidence boundaries

| Check | Executed by | Proves | Does not prove |
| --- | --- | --- | --- |
| Quality gate + Android stage (`global-astra-release-gate.log`, 09:01) | Global/Astra | lint/typecheck/321+9/bundle; 118+56 JVM | runtime against Supabase |
| Deno 80 / PGlite 56 + 122 | Global/Astra **and reproduced here** | handlers, RPCs, triggers, RLS, publication, heartbeat-through-SQL | multi-connection locks, managed-schema specifics, production data shape |
| Dashboard 321 (Node 20) | gate **and reproduced here** | hook/UI logic incl. hint wire, role gating, freshness | browser rendering, real PostgREST/Realtime |
| Companion targeted 24 (JUnit XML) | reproduced here | hint authorization, media-path validation, 401 policy, poll coalescing | device behaviour |
| Quest isolated runs | Android stream | protocol/playback/lifecycle vs loopback fixture | cloud transport, visual quality |
| Browser suite, native races, staging transport | nobody | — | — |

## 7. Summary for the coordinating session

- **Code blockers:** none remaining in audited scope.
- **Toolchain (non-blocking):** T1 — pin Node (`engines`/`.nvmrc`) and guard jsdom
  `localStorage` so Node ≥ 25 cannot invalidate local dashboard runs.
- **Accepted trade-offs:** §4 items 1–7, to be stated in release notes.
- **Release remains blocked** until §5 items 1–10 produce evidence; no production
  readiness is asserted here.
