# Real-dashboard hermetic browser tests

`scripts/run_e2e_suite.py` starts the **real Vite/React dashboard** and an owned
`127.0.0.1` HTTP API fixture. It replaces the former `file://` showcase test.
The showcase HTML is a demo, not evidence of application or Quest behavior.

## Run

From the repository root (Python 3.10+, pnpm dependencies installed):

```sh
python3 -m venv .venv-e2e
.venv-e2e/bin/pip install -r scripts/e2e/requirements.txt
.venv-e2e/bin/python -m playwright install chromium
.venv-e2e/bin/python scripts/run_e2e_suite.py --help
.venv-e2e/bin/python scripts/run_e2e_suite.py --artifacts artifacts/e2e
```

The runner explicitly overrides `VITE_SUPABASE_URL=http://127.0.0.1:<owned-api-port>`
and `VITE_SUPABASE_PUBLISHABLE_KEY=local-e2e-public-key` in Vite's environment.
Existing `.env` production values cannot take precedence over these overrides.
Use `--api-port 54329` for a fixed backend port, `--port 4189` for another Vite
port, or `--browser-executable /path/to/chromium` with an existing installation.
Browser selection: `--cdp-url` attaches to Chromium; otherwise the runner launches
headless Chromium from `--browser-executable` or the system
`/Applications/Google Chrome.app` binary with fake media-stream flags, and falls
back to Playwright WebKit when that launch raises (for example the macOS sandbox
`MachPortRendezvousServer` restriction). Set `POETICS_E2E_BROWSER=webkit` to run
WebKit directly; both engines must pass all eight scenarios. The harness installs
an init script that gives html5-qrcode one `videoinput` device and a painted
canvas `MediaStream` when native `getUserMedia` is unavailable or denied, so the
check-in dialog starts without a real camera (no QR decoding is proven). While
`context.set_offline(True)` is active (plus a two-second reconnect grace window)
only transport abort messages (`access control checks`, `Load failed`,
`Failed to fetch`, `NetworkError`, `net::ERR_*`) are ignored; other console
errors still fail the case.
The backend defaults to an OS-assigned free port. Vite uses `--strictPort`.
Only the runner's own server process group is shut down on exit.

If an existing dedicated automation browser exposes a loopback CDP port, use
`--cdp-url http://127.0.0.1:9333`. The suite creates isolated test contexts, closes
only those contexts, and leaves the existing browser running. Do not attach to a
personal browser profile. A connection or page-creation failure remains a failed
verification, not a skipped check.

```sh
# Targeted browser scenario:
.venv-e2e/bin/python scripts/run_e2e_suite.py --case booking-checkin

# Fixture and network-boundary checks (the second needs Playwright installed but no browser):
python3 -m unittest scripts.e2e.test_mock_backend -v
PYTHONPATH=scripts:apps/dashboard/e2e .venv-e2e/bin/python -m unittest discover -s apps/dashboard/e2e -p 'test_*.py' -v

# Real localhost HTTP concurrency against the same fixture:
python3 scripts/fleet_simulator.py --pods 16 --rounds 10 --output artifacts/e2e/fleet.json
```

## Scenarios and proof boundaries

| Case | Assertions |
| --- | --- |
| `auth-isolation` | Protected route requires password login; actual auth request; real organization picker; Alpha queries explicitly scoped; Beta records absent; org switch clears stale Alpha views; logout survives reload |
| `durable-commands` | Explicit experience selection enables Play; real Play/Pause/Resume/Stop buttons insert unique durable command records with correct tenant/device/video payload; mocked `command_hint` follows insertion and reuses its ID without private execution payloads; legacy `command` broadcasts fail the case; fixture heartbeat drives confirmed playback |
| `routes` | Real floor map, device inventory, scheduling and reports routes; persisted keyboard pod positioning; seeded scheduled guest; nonzero revenue; screenshots |
| `setup` | Central operator On It/Done actions persist acknowledged/completed states and operator identity |
| `booking-checkin` | Anonymous token-scoped availability; full slot disabled; details/consent; booking POST; confirmation/code/canvas; authenticated manual check-in; duplicate check-in UI |
| `mobile` | 390px station queue, real setup acknowledgement/completion, pods and check-in views; reports role gate redirects station operator |
| `reconnect` | Cached UI remains while browser offline; reconnect + reload refetches changed HTTP fixture data |
| `offline-replay` | Actual floor-map edit and cached PIN check-in while offline; scoped persistent queue; reconnect HTTP replay; pending-confirmation UI |

The runner writes per-case screenshots, DOM text, console logs, API requests,
Playwright trace ZIPs, `vite.log`, and `results.json`. Any failing case exits 1.
Unknown backend endpoints/operators fail closed. Unexpected console errors,
React warnings, page exceptions, HTTP >=400 (including asset 404s), and outside
HTTP/WebSocket attempts fail the case. Service workers are blocked so they
cannot bypass routing. Only exact owned Vite/API origins reach the network.
The Figtree Google Fonts stylesheet is explicitly fulfilled with an empty local
fixture, so screenshots use system fallback fonts; no font connection leaves
the browser. Supabase Phoenix messages are intercepted and answered locally;
Vite's exact localhost HMR socket is allowed.

These are **application UI / client contract tests**. The HTTP backend is an
explicit in-memory fake, not a Postgres implementation. Tenant checks prove
client filtering, picker/cache behavior, and fixture authorization only, not
deployed RLS. No OAuth consent, Stripe, transactional email, physical QR-camera
decoding, native Quest/kiosk playback, radio conditions, hardware telemetry, or
network SLA is certified. The `offline-replay` case covers one browser station;
disconnected stations cannot coordinate duplicate admissions. `reconnect` alone
must not be cited as replay/persistence proof.

## Offline integration extension point

`Harness` exposes `page`, `context`, `backend.tables`, `backend.requests`, and
`wait_backend`. Add real UI actions while `context.set_offline(True)`, then
restore networking and assert the actual PATCH/check-in HTTP request count,
scope and durable fixture state. The fixture supports scoped `pods` and
`setup_requests` PATCH/select responses plus `checkin-booking` with
`organization_id`. For offline PIN cache tests seed `customer_bookings` with a
today-dated `timeslot_events` nested row before login (the public booking
scenario deliberately uses tomorrow to avoid clock-dependent availability).
`USER`, `ORG_A`, `ORG_B`, `POD_A` and other deterministic IDs are exported from
`scripts/e2e/mock_backend.py`. Do not replace React components or call app
handlers through `page.evaluate`; browser actions should remain user-driven.

## Integration needs

`pnpm test:e2e` invokes the runner through uv. Dashboard CI installs the pinned
Python requirement and Chromium, runs the suite, and uploads artifacts even on
failure. Browser verification requires an environment able to launch
Chromium; sandboxed macOS shells may reject MachPort bootstrap registration.
Treat a browser startup failure as failed/unverified, never as a skip/pass.

Round-2 static integration review corrected the explicit experience-selection
precondition, station-role entry route and hint-event assertions. The eight
browser scenarios were since executed on macOS in both system Chromium and
Playwright WebKit (8/8 each) after the favicon moved to the local
`/pwa-icon-192.png`; the previous external favicon was blocked by the guard in
Chromium and failed every case.
