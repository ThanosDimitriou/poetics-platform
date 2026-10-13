import { createCheckinHandler, type CheckinDatabase } from "./handler.ts";

const ORG = "11111111-1111-4111-8111-111111111111";
const OTHER_ORG = "22222222-2222-4222-8222-222222222222";
const ID = "33333333-3333-4333-8333-333333333333";
const EVENT = "44444444-4444-4444-8444-444444444444";
const STAMP = "2026-10-13T10:00:00.000Z";
type Row = Record<string, unknown>;

function assert(value: unknown, message = "Assertion failed"): asserts value {
  if (!value) throw new Error(message);
}

function fixture(overrides: Row = {}, options: {
  member?: boolean;
  auth?: boolean;
  rpcError?: boolean;
  updateError?: boolean;
  race?: Row;
} = {}) {
  let row: Row = {
    id: ID, organization_id: ORG, event_id: EVENT, booking_code: "123456",
    guest_name: "Guest", timeslot: "10:00-10:20", status: "confirmed",
    checked_in_at: null, experience_id: "experience", pod_id: "pod", ...overrides,
  };
  const calls: { table: string; action: string; filters: [string, unknown][]; columns?: string }[] = [];
  let writes = 0;
  let updates = 0;
  const db = {
    rpc(name: string, args: Row) {
      assert(name === "is_org_member");
      assert(args.request_user_id === "operator");
      calls.push({ table: "rpc", action: name, filters: Object.entries(args) });
      return Promise.resolve({ data: options.member !== false, error: options.rpcError ? { message: "rpc failed" } : null });
    },
    from(table: string) {
      const call = { table, action: "select", filters: [] as [string, unknown][], columns: "" };
      calls.push(call);
      let patch: Row | undefined;
      const query = {
        select(columns: string) { call.columns = columns; return query; },
        update(value: Row) { call.action = "update"; patch = value; return query; },
        eq(key: string, value: unknown) { call.filters.push([key, value]); return query; },
        is(key: string, value: unknown) { call.filters.push([key, value]); return query; },
        maybeSingle() {
          if (table !== "customer_bookings") {
            assert(calls.some((c) => c.table === "rpc"), "Related data read before authorization");
            assert(call.filters.some(([k, v]) => k === "organization_id" && v === ORG), "Unscoped related read");
            return Promise.resolve({ data: { name: table, event_date: "2026-10-13" }, error: null });
          }
          if (patch) {
            updates++;
            if (options.updateError) return Promise.resolve({ data: null, error: { message: "write failed" } });
            if (options.race) row = { ...row, ...options.race };
          }
          const matches = call.filters.every(([key, value]) => row[key] === value);
          if (matches && patch) { row = { ...row, ...patch }; writes++; }
          return Promise.resolve({ data: matches ? { ...row } : null, error: null });
        },
      };
      return query;
    },
  };
  const handler = createCheckinHandler({
    database: db as CheckinDatabase,
    authenticate: () => Promise.resolve(options.auth === false ? null : "operator"),
    anonKey: "anonymous-key",
    now: () => new Date(STAMP),
  });
  return {
    calls,
    get row() { return row; },
    get writes() { return writes; },
    get updates() { return updates; },
    request: (body: unknown = { booking_id: ID, organization_id: ORG }, auth = "Bearer session") => handler(new Request("http://localhost/checkin-booking", {
      method: "POST", headers: { Authorization: auth, "Content-Type": "application/json" }, body: JSON.stringify(body),
    })),
    handler,
  };
}

Deno.test("requires a verified session before any database access", async () => {
  for (const authorization of ["", "Bearer anonymous-key", "Bearer "]) {
    const f = fixture();
    assert((await f.request(undefined, authorization)).status === 401);
    assert(f.calls.length === 0);
  }
  const f = fixture({}, { auth: false });
  assert((await f.request()).status === 401);
  assert(f.calls.length === 0);
});

Deno.test("validates request context instead of silently dropping malformed scope", async () => {
  for (const body of [null, [], {}, { booking_id: ID, organization_id: null }, { booking_id: ID, organization_id: "" }, { booking_id: ID, event_id: 10 }, { booking_code: 123456 }, { booking_id: "not-a-uuid" }]) {
    const f = fixture();
    assert((await f.request(body)).status === 400, JSON.stringify(body));
    assert(f.calls.length === 0);
  }
});

Deno.test("authorizes supplied organization before any booking read", async () => {
  const f = fixture({}, { member: false });
  assert((await f.request()).status === 403);
  assert(f.calls.length === 1 && f.calls[0].table === "rpc");
});

Deno.test("membership RPC failure fails closed", async () => {
  const f = fixture({}, { rpcError: true });
  assert((await f.request()).status === 500);
  assert(f.calls.length === 1);
});

Deno.test("org and optional event context constrain booking lookup", async () => {
  for (const body of [
    { booking_id: ID, organization_id: OTHER_ORG },
    { booking_id: ID, organization_id: ORG, event_id: OTHER_ORG },
    { booking_id: ID, organization_id: ORG, booking_code: "wrong" },
  ]) {
    const f = fixture();
    assert((await f.request(body)).status === 404);
    assert(f.writes === 0);
    assert(!f.calls.some((c) => ["experiences", "pods", "timeslot_events"].includes(c.table)));
  }
});

Deno.test("legacy code request resolves only identity before authorization", async () => {
  const f = fixture({}, { member: false });
  assert((await f.request({ booking_code: "123456" })).status === 403);
  assert(f.calls.length === 2);
  assert(f.calls[0].columns === "id, organization_id");
});

Deno.test("null organization never bypasses authorization", async () => {
  const f = fixture({ organization_id: null });
  assert((await f.request({ booking_code: "123456" })).status === 403);
  assert(f.writes === 0 && f.calls.length === 1);
});

Deno.test("rejects cancelled, unpaid, expired and unknown booking states", async () => {
  for (const status of ["cancelled", "payment_pending", "expired", "refunded", "pending", "unknown", "checked_in"]) {
    const f = fixture({ status });
    assert((await f.request()).status === 409, status);
    assert(f.updates === 0);
  }
});

Deno.test("rejects explicit unpaid payment state even on confirmed records", async () => {
  for (const payment_status of ["unpaid", "pending", "refunded", null]) {
    const f = fixture({ payment_status });
    assert((await f.request()).status === 409);
    assert(f.updates === 0);
  }
});

Deno.test("confirmed bookings return the persisted timestamp and preserve CheckinResult", async () => {
  for (const payment of [{}, { payment_status: "paid" }, { payment_status: "not_required" }]) {
    const f = fixture(payment);
    const response = await f.request({ booking_id: ID, organization_id: ORG, event_id: EVENT });
    assert(response.status === 200);
    const result = await response.json();
    assert(result.success && !result.already_checked_in);
    assert(result.booking.id === ID && result.booking.booking_code === "123456");
    assert(result.booking.guest_name === "Guest" && result.booking.timeslot === "10:00-10:20");
    assert(result.booking.experience === "experiences" && result.booking.pod === "pods");
    assert(result.booking.event_name === "timeslot_events" && result.booking.event_date === "2026-10-13");
    assert(result.booking.checked_in_at === f.row.checked_in_at && f.row.checked_in_at === STAMP);
    assert(f.writes === 1);
    const update = f.calls.find((c) => c.action === "update")!;
    for (const [key, value] of Object.entries({ id: ID, organization_id: ORG, event_id: EVENT, checked_in_at: null, status: "confirmed", ...payment })) {
      assert(update.filters.some(([k, v]) => k === key && v === value), `Missing CAS filter ${key}`);
    }
  }
});

Deno.test("hidden platform-owner access uses the existing is_org_member helper", async () => {
  const f = fixture(); // RPC true models virtual owner, without membership row reads/inserts.
  assert((await f.request()).status === 200);
  assert(f.calls[0].action === "is_org_member");
  assert(!f.calls.some((c) => c.table === "organization_members"));
});

Deno.test("repeat check-in preserves the first timestamp without another write", async () => {
  const f = fixture();
  const first = await (await f.request()).json();
  const second = await (await f.request()).json();
  assert(!first.already_checked_in && second.already_checked_in);
  assert(first.booking.checked_in_at === second.booking.checked_in_at && f.writes === 1);
});

Deno.test("concurrent check-ins converge on the winner timestamp", async () => {
  const f = fixture();
  const responses = await Promise.all([f.request(), f.request()]);
  const results = await Promise.all(responses.map((r) => r.json()));
  assert(responses.every((r) => r.status === 200));
  assert(results.filter((r) => r.already_checked_in).length === 1);
  assert(results.every((r) => r.booking.checked_in_at === STAMP));
  assert(f.writes === 1);
});

Deno.test("CAS does not overwrite a concurrent cancellation or payment change", async () => {
  for (const race of [{ status: "cancelled" }, { payment_status: "refunded" }, { event_id: OTHER_ORG }, { organization_id: OTHER_ORG }]) {
    const f = fixture({ payment_status: "paid" }, { race });
    assert((await f.request()).status === 409);
    assert(f.writes === 0);
  }
});

Deno.test("cancelled bookings with an old check-in stamp cannot masquerade as successful replays", async () => {
  const f = fixture({ status: "cancelled", checked_in_at: STAMP });
  assert((await f.request()).status === 409);
  assert(f.updates === 0);
});

Deno.test("write errors never claim success", async () => {
  const f = fixture({}, { updateError: true });
  assert((await f.request()).status === 500);
  assert(f.writes === 0);
});

Deno.test("CORS preflight and method rejection do not access the database", async () => {
  const f = fixture();
  assert((await f.handler(new Request("http://localhost", { method: "OPTIONS" }))).status === 200);
  assert((await f.handler(new Request("http://localhost"))).status === 405);
  assert(f.calls.length === 0);
});
