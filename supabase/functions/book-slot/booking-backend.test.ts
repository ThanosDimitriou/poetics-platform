import {
  createBookSlotHandler, createCheckoutHandler, createStripeWebhookHandler,
  createVerifyCheckoutHandler, type Booking, type BookingDatabase, type CheckoutSession,
} from "../_shared/booking-backend.ts";

const ID = "11111111-1111-4111-8111-111111111111";
const ORG = "22222222-2222-4222-8222-222222222222";
const EVENT = "33333333-3333-4333-8333-333333333333";
const EXP = "44444444-4444-4444-8444-444444444444";
const input = { token: "local-booking-token", guest_name: "Guest", guest_email: "guest@example.test", experience_id: EXP, event_id: EVENT, timeslot: "10:00-10:20" };
const booking: Booking = { booking_id: ID, booking_code: "000042", guest_name: "Guest", guest_email: input.guest_email,
  timeslot: input.timeslot, status: "confirmed", experience: "Film", event_name: "Event", event_date: "2026-10-13", organization_id: ORG, event_id: EVENT };
const paid: CheckoutSession = { id: "cs_test_bound", mode: "payment", status: "complete", payment_status: "paid", amount_total: 500, currency: "eur", metadata: { booking_id: ID } };
const snapshot = { guest_email: input.guest_email, event_name: booking.event_name, experience: booking.experience, timeslot: input.timeslot, token: input.token, app_url: "https://booking.example.test" };
function assert(value: unknown, message = "Assertion failed"): asserts value { if (!value) throw new Error(message); }
function request(value: unknown, signature?: string) {
  return new Request("http://localhost", { method: "POST", headers: { "content-type": "application/json", ...(signature ? { "stripe-signature": signature } : {}) }, body: JSON.stringify(value) });
}
function database(data: unknown = { booking }, error: { message: string; code?: string } | null = null) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  const db: BookingDatabase = { rpc(name, args) { calls.push({ name, args }); return Promise.resolve({ data, error }); } };
  return { db, calls };
}

Deno.test("public book-slot rejects forged pending_booking_id before any RPC", async () => {
  const f = database();
  const handler = createBookSlotHandler({ database: f.db });
  assert((await handler(request({ ...input, pending_booking_id: ID }))).status === 403);
  assert(f.calls.length === 0);
});

Deno.test("public book-slot cannot inject payment mode or verified state", async () => {
  const f = database();
  const result = await createBookSlotHandler({ database: f.db })(request({ ...input, mode: "payment", paid: true, organization_id: ORG, stripe_session_id: paid.id }));
  assert(result.status === 200);
  assert(f.calls.length === 1 && f.calls[0].name === "allocate_customer_booking");
  const forwarded = f.calls[0].args.p_request as Record<string, unknown>;
  assert(forwarded.mode === "free" && !("paid" in forwarded) && !("organization_id" in forwarded));
  const responseBooking = (await result.json()).booking;
  assert(responseBooking.booking_id === ID);
  assert(responseBooking.booking_code === "000042");
});

Deno.test("SQL tenant/prepayment denial is fail closed and capacity conflicts are 409", async () => {
  for (const [code, status] of [["42501",403],["23505",409],["23514",409],["54000",503],["XX000",503]] as const) {
    const f = database(null, { code, message: "Rejected by SQL" });
    const res = await createBookSlotHandler({ database: f.db })(request(input));
    assert(res.status === status);
    assert(!(await res.json()).success);
  }
});

Deno.test("invalid bodies and malformed IDs never touch the database", async () => {
  for (const body of [null, [], {}, { ...input, event_id: "wrong" }, { ...input, waitlist: "true" }, { ...input, idempotency_key: "" }]) {
    const f = database();
    assert((await createBookSlotHandler({ database: f.db })(request(body))).status === 400);
    assert(f.calls.length === 0);
  }
});

Deno.test("paid session without booking metadata cannot authorize arbitrary booking_id", async () => {
  const f = database(booking);
  const handler = createVerifyCheckoutHandler({ database: f.db, retrieveSession: () => Promise.resolve({ ...paid, metadata: {} }) });
  assert((await handler(request({ session_id: paid.id, booking_id: ID }))).status === 403);
  assert(f.calls.length === 0);
});

Deno.test("session/booking mismatch rejects before a database read", async () => {
  const f = database(booking);
  const handler = createVerifyCheckoutHandler({ database: f.db, retrieveSession: () => Promise.resolve(paid) });
  assert((await handler(request({ session_id: paid.id, booking_id: EXP }))).status === 403);
  assert(f.calls.length === 0);
});

Deno.test("unpaid verification returns pending without PII or mutation", async () => {
  const f = database(booking);
  const handler = createVerifyCheckoutHandler({ database: f.db, retrieveSession: () => Promise.resolve({ ...paid, payment_status: "unpaid" }) });
  const response = await handler(request({ session_id: paid.id }));
  assert(response.status === 202 && (await response.json()).pending);
  assert(f.calls.length === 0);
});

Deno.test("verification finalizes only the Stripe-bound booking with amount and currency", async () => {
  const f = database(booking);
  const handler = createVerifyCheckoutHandler({ database: f.db, retrieveSession: () => Promise.resolve(paid) });
  const response = await handler(request({ session_id: paid.id }));
  assert(response.status === 200 && (await response.json()).booking.booking_id === ID);
  assert(f.calls[0].name === "finalize_booking_payment");
  assert(JSON.stringify(f.calls[0].args) === JSON.stringify({ p_booking_id: ID, p_session_id: paid.id, p_amount_cents: 500, p_currency: "eur" }));
});

Deno.test("verification rejects non-payment, wrong currency, incomplete and zero-amount sessions", async () => {
  for (const patch of [{ mode: "subscription" }, { currency: "usd" }, { status: "open" }, { amount_total: 0 }, { amount_total: null }]) {
    const f = database(booking);
    const handler = createVerifyCheckoutHandler({ database: f.db, retrieveSession: () => Promise.resolve({ ...paid, ...patch }) });
    assert((await handler(request({ session_id: paid.id }))).status === 409);
    assert(f.calls.length === 0);
  }
});

Deno.test("database fulfillment errors are retriable for verification", async () => {
  const f = database(null, { code: "23514", message: "Hold lost" });
  const handler = createVerifyCheckoutHandler({ database: f.db, retrieveSession: () => Promise.resolve(paid) });
  assert((await handler(request({ session_id: paid.id }))).status === 503);
});

Deno.test("webhook requires valid raw-body signature before any database operation", async () => {
  const f = database(booking);
  const handler = createStripeWebhookHandler({ database: f.db, verifyEvent: () => Promise.reject(new Error("bad signature")) });
  assert((await handler(request({}))).status === 400);
  assert((await handler(request({}, "invalid"))).status === 400);
  assert(f.calls.length === 0);
});

Deno.test("unpaid checkout completion waits for async payment success", async () => {
  const f = database(booking);
  const handler = createStripeWebhookHandler({ database: f.db, verifyEvent: () => Promise.resolve({ type: "checkout.session.completed", data: { object: { ...paid, payment_status: "unpaid" } } }) });
  assert((await handler(request({}, "verified"))).status === 200);
  assert(f.calls.length === 0);
});

Deno.test("paid synchronous and asynchronous webhook events finalize through one RPC", async () => {
  for (const type of ["checkout.session.completed", "checkout.session.async_payment_succeeded"]) {
    const f = database(booking);
    const handler = createStripeWebhookHandler({ database: f.db, verifyEvent: () => Promise.resolve({ type, data: { object: paid } }) });
    assert((await handler(request({}, "verified"))).status === 200);
    assert(f.calls.length === 1 && f.calls[0].name === "finalize_booking_payment");
  }
});

Deno.test("webhook persistence failure is 503, never an acknowledgement", async () => {
  const f = database(null, { code: "42501", message: "binding not persisted yet" });
  const handler = createStripeWebhookHandler({ database: f.db, verifyEvent: () => Promise.resolve({ type: "checkout.session.completed", data: { object: paid } }) });
  assert((await handler(request({}, "verified"))).status === 503);
});

Deno.test("malformed paid webhook metadata is retriable, not silently dropped", async () => {
  const f = database(booking);
  const handler = createStripeWebhookHandler({ database: f.db, verifyEvent: () => Promise.resolve({ type: "checkout.session.completed", data: { object: { ...paid, metadata: {} } } }) });
  assert((await handler(request({}, "verified"))).status === 503);
  assert(f.calls.length === 0);
});

Deno.test("expiration is session-bound and SQL failure is retriable", async () => {
  for (const error of [null, { code: "42501", message: "Wrong session" }]) {
    const f = database(null, error);
    const handler = createStripeWebhookHandler({ database: f.db, verifyEvent: () => Promise.resolve({ type: "checkout.session.expired", data: { object: paid } }) });
    assert((await handler(request({}, "verified"))).status === (error ? 503 : 200));
    assert(f.calls[0].name === "expire_booking_checkout" && f.calls[0].args.p_session_id === paid.id);
  }
});

Deno.test("checkout uses trusted origin, durable amount and stable idempotency", async () => {
  const payment = { booking_id: ID, amount_cents: 500, currency: "eur", created_at: "2026-10-13T10:00:00Z", stripe_session_id: null, state: "pending", checkout_snapshot: snapshot };
  const f = database({ booking, payment });
  const creations: { input: Record<string, unknown>; key: string }[] = [];
  const handler = createCheckoutHandler({ database: f.db, appUrl: "https://booking.example.test",
    createSession: (input, key) => { creations.push({ input, key }); return Promise.resolve({ ...paid, status: "open", url: "https://checkout.stripe.test/session" }); },
    retrieveSession: () => Promise.reject(new Error("Unexpected retrieval")),
  });
  for (let i = 0; i < 2; i++) assert((await handler(request({ ...input, amount: 1 }))).status === 200);
  assert(creations.length === 2 && JSON.stringify(creations[0]) === JSON.stringify(creations[1]));
  assert(creations[0].key === `booking-checkout:${ID}`);
  assert(String(creations[0].input.success_url).startsWith("https://booking.example.test/"));
  assert(f.calls.filter((c) => c.name === "bind_booking_checkout").length === 2);
  const items = creations[0].input.line_items as { price_data: { unit_amount: number } }[];
  assert(items[0].price_data.unit_amount === 500);
});

Deno.test("checkout binding failure never exposes an unbound payment URL", async () => {
  const f = database({ booking, payment: { amount_cents: 500, currency: "eur", created_at: "2026-10-13T10:00:00Z", state: "pending", checkout_snapshot: snapshot } });
  const base = f.db.rpc;
  f.db.rpc = (name, args) => name === "bind_booking_checkout" ? Promise.resolve({ data: null, error: { message: "offline" } }) : base(name, args);
  const handler = createCheckoutHandler({ database: f.db, appUrl: "https://booking.example.test",
    createSession: () => Promise.resolve({ ...paid, status: "open", url: "https://checkout.stripe.test/session" }), retrieveSession: () => Promise.resolve(paid),
  });
  const response = await handler(request(input));
  assert(response.status === 503 && !(await response.json()).url);
});

Deno.test("missing trusted checkout origin rejects before creating a database hold", async () => {
  const f = database();
  const handler = createCheckoutHandler({ database: f.db, appUrl: "", createSession: () => Promise.resolve(paid), retrieveSession: () => Promise.resolve(paid) });
  assert((await handler(request(input))).status === 503);
  assert(f.calls.length === 0);
});
