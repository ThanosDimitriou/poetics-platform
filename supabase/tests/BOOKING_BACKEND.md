# Booking transaction hardening

## Scope and API contract

Migration `20261013041627_atomic_booking_allocation.sql` must be applied before
deploying the four booking/payment Edge Functions. No production changes were
performed during implementation.

- `book-slot` keeps its public booking-token request and `{success, booking}`
  response. `pending_booking_id` is now rejected with 403, including service
  callers: payment fulfillment goes directly through a service-only RPC.
- Both booking/checkout creation accept optional `idempotency_key` (1–200 chars).
  Retry the same logical attempt with the same key. Without a key, an exact
  normalized request is deduplicated by SHA-256. An intentional second identical
  booking or retry of an expired attempt needs a new key.
- Every event must explicitly configure `timeslot_events.time_zone` as an IANA
  venue zone such as `Europe/Athens`, or deliberately select `UTC`. The nullable
  column has **no default and no automatic backfill**. The baseline data provides
  no reliable venue-zone source; browser locale, server zone, guest hints, and
  organization names are not authority. NULL disables new public allocations
  with 409 until an operator confirms the venue zone. Invalid names and zone
  abbreviations such as `CET` are rejected on event insert/update.
- New allocations convert event-local slot labels to absolute instants, reject
  ended events and slots at/before the database clock, and correctly advance
  overnight slots to the following venue date. Time is checked after acquiring
  locks using `clock_timestamp()`, not stale transaction-start `now()`. Client
  `client_now`/`client_local_*` values never authorize eligibility. Local metadata
  fields remain accepted for compatibility, but are not used as a clock.
- Ambiguous/nonexistent DST local slot boundaries fail closed. The current
  HH:MM label model cannot distinguish repeated fall-back occurrences; revise
  the event schedule rather than silently selecting an offset.
- Payment preparation requires the slot to start more than 35 minutes in the
  future, so its fixed Stripe session cannot remain open beyond the slot start.
  Already-created pending checkout retries and binding reject a stored slot that
  has started. Successful completed-booking replays and delayed verified-payment
  delivery do not create a new capacity allocation.
- New bookings persist `customer_bookings.slot_starts_at` (timestamptz). Booking
  result objects add `slot_starts_at` and `event_time_zone`. Historical booking
  timestamps remain NULL; no time-zone guess/backfill is performed.
- `create-checkout-session` still returns `{url}`. It now reserves the actual
  capacity atomically before opening checkout. Pending holds last 40 minutes;
  Stripe checkout expires 35 minutes after intent creation. Card payments are
  explicitly selected so settlement does not outlive a short reservation hold.
- `BOOKING_APP_URL` is a required trusted HTTPS dashboard origin (HTTP is allowed
  for localhost/127.0.0.1 only). Request Origin/Referer is no longer trusted for
  checkout redirect destinations. Snapshotting preserves stable Stripe creation
  parameters across event edits and request retries.
- `verify-checkout-session` requires `session_id`; optional `booking_id` must
  match mandatory Stripe metadata. A paid session without booking metadata does
  not authorize an arbitrary booking UUID.
- Stripe signed events and server-retrieved sessions must prove paid/complete
  checkout, the stored session ID, expected amount, and currency. Payment
  fulfillment/database failures return 503, enabling retries. Unpaid completed
  checkout does not fulfill; async-success is handled separately.
- `supabase/config.toml` explicitly disables gateway JWT verification only for
  `stripe-webhook`; its handler verifies Stripe's raw-body signature.

The SQL RPCs are SECURITY INVOKER, EXECUTE-revoked from PUBLIC/anon/authenticated,
and granted only to service_role. Private payment/request-key tables have RLS,
no browser grants, and no browser policies. The existing hidden platform-owner
membership convention is unchanged.

## Atomicity and capacity

### Six-digit booking-code contract (B3)

New `customer_bookings.booking_code` values are **strings matching
`^[0-9]{6}$`**, from `000000` through `999999`. Keep them as strings across the
email, QR/manual entry, offline cache, and replay layers; parsing as a number
would discard meaningful leading zeros. Booking UUIDs remain the durable replay
identity. An actual SQL-generated verification sample was `"337089"`; handler
fixtures use `"000042"` to exercise zero preservation.

The allocator draws the cryptographically random first 20 UUIDv4 bits, rejecting
values >=1,000,000 rather than introducing modulo bias. Each allocation permits
at most **64 draws**, counting both out-of-range samples and collisions. Its
`INSERT ... ON CONFLICT (booking_code) DO NOTHING` relies on the existing global
`customer_bookings_booking_code_key` unique index, including concurrent writers
in other organizations/events. It does not catch unrelated unique violations.
Idempotent replay returns the original code without generating another one.

This is a finite namespace of **1,000,000 retained numeric codes globally**.
Legacy six-digit rows—including cancelled and expired bookings—consume codes;
there is no automatic recycling. High occupancy can exhaust the bounded draw
budget before the entire namespace is full. After 64 failed draws, SQLSTATE
54000 produces a retriable HTTP 503 and the transaction rolls back all capacity,
reservation, booking, payment-intent, and request-key writes. Persistent failures
require an explicit retention/code-space decision, not an unbounded retry loop.

Actual SQL regression tests force three collisions against a different tenant's
legacy cancelled code, then allocate an unused zero-prefixed code through the
real unique index. They also force all 64 draws to collide/reject and verify
complete rollback, then successfully retry the same request. Randomness is
overridden only by replacing the helper inside the disposable test database;
production has no request parameter or configuration override for code choice.

Allocation validates token organization, event organization/series, active event
experience membership, generated slot boundaries, and prepayment requirement.
It takes transaction-scoped request-key and organization/event advisory locks.
Reservation, assignment, booking, request key, and optional payment intent are
created in the same transaction. Any late error rolls back all of them.

Assignment/block triggers share the event lock and check occupied capacity,
tenant relationships, and reservation ownership. Direct dashboard writes cannot
bypass the allocator's capacity guard. Existing historical duplicate assignments
are not deleted; an operator data audit is needed before any future unique-index
cleanup. These triggers also reject newly written null-org relationships.

Payment finalization never takes guest/event/experience/slot information from a
public request. It operates on the persisted booking/session binding. Repeated
webhook and verification calls return the existing result; paid_at is stable.
Expired/failed checkout releases its pending capacity in one transaction and
cannot cancel an already-paid booking. Abandoned unpaid holds are cleaned when
allocating another booking in their event.

## Hermetic verification

Install the isolated, pinned test dependency once with `npm ci --prefix
supabase/tests --ignore-scripts`, then run offline:

```sh
npm --prefix supabase/tests run test:handlers
npm --prefix supabase/tests run test:sql
```

The SQL tests extract actual baseline table definitions from migrations 000001
and 000008, apply 000011 and the new migration, then seed only synthetic records.
They execute real PostgreSQL compiled to WASM (PGlite 0.5.9), not a SQL mock.
`PGLITE_MODULE=/absolute/path/to/dist/index.js` can supply a separately cached
copy instead. Test execution makes no network requests.

PGlite serializes calls on one connection. Its simultaneous caller test proves
capacity/idempotency results, **not independent-connection lock contention**.
The separate native runner uses psql subprocesses and a synchronization barrier:

```sh
POSTGRES_TEST_URL=postgresql://postgres:postgres@127.0.0.1:5432/poetics_test_booking \
  python3 supabase/tests/booking-races.py
```

Use a fresh empty disposable database; the script refuses non-loopback URLs,
non-test database names, and nonempty public schemas. It checks independent
capacity races, dedup races, concurrent paid finalization, and a direct dashboard
insert racing the RPC. It retains the fixture for inspection.

## Remaining release verification / bootstrap issues

- **Required frontend/model coordination:** regenerate Supabase types for event
  `time_zone` and booking `slot_starts_at`; add an explicit venue-zone selector to
  event/series creation and editing; preserve it when cloning days; show the venue
  zone in public booking/confirmation UI. Existing events require a separately
  operator-confirmed backfill. New event rows may remain NULL while being edited,
  but public booking must display a configuration error rather than guessing.
- `get-availability` now consumes the service-only `booking_event_slot_times`
  RPC, using the same venue-time conversion and 35-minute paid cutoff. It reports
  zero availability for expired/unconfigured slots and ignores client clocks.
  Responses add event `time_zone`, `booking_configured`, and each slot's
  `slot_starts_at`. The UI must distinguish missing configuration from sold-out
  capacity and display venue-local times explicitly. Deploy this Edge Function
  alongside the updated migration/booking handlers.

- Native multi-connection tests could not run in this environment: no psql/native
  PostgreSQL installation; Docker's Colima socket is absent; `colima start` fails
  in Lima with `user: unknown userid 501`. Do not claim native race proof.
- Full migration-chain bootstrap was not verified. Existing historical import
  migrations include production organization/user/guest IDs and data deletions.
  Do not use them as test fixtures. Making a safe full local bootstrap is a
  separate migration/data-fixture task; the tests intentionally extract only
  actual schema DDL and use synthetic seed data.
- Preexisting pending/paid Stripe sessions have no rows in the new payment intent
  table. They fail closed instead of gaining a binding from untrusted input.
  Before rollout, reconcile/drain old pending checkouts or perform a separately
  reviewed backfill from verified Stripe records. Never infer payment from status
  alone. No legacy payment backfill is included here.
- An expired hold that later receives proof of successful payment fails with 503
  and requires reconciliation/refund; the function never creates capacity beyond
  the available slot. Delivery/reconciliation monitoring remains operational work.
- Booking email notification is attempted after commit using the existing email
  queue. It is not in the SQL booking transaction and is not a transactional outbox.
- Stripe 17.7.0 entrypoints now use its supported `2025-02-24.acacia` API version;
  the previous `2025-03-31.basil` value mismatched that SDK's actual types.

Passing local SQL/handler tests does not establish release readiness. Native
contention, full migration-chain compatibility, old-payment reconciliation, and
deployment configuration must still be verified.
