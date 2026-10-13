import { errorResponse, jsonResponse, optionsResponse } from "./cors.ts";

export interface BookingDatabase {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{
    data: unknown;
    error: { message: string; code?: string } | null;
  }>;
}

export interface CheckoutSession {
  id: string;
  url?: string | null;
  mode: string | null;
  status: string | null;
  payment_status: string;
  amount_total: number | null;
  currency: string | null;
  metadata: Record<string, string> | null;
}

export interface Booking {
  booking_id: string;
  booking_code: string;
  guest_name: string;
  guest_email: string;
  timeslot: string;
  status: string;
  experience: string;
  event_name: string;
  event_date: string;
  event_time_zone?: string | null;
  slot_starts_at?: string | null;
  organization_id: string;
  event_id: string;
}

interface Allocation {
  booking: Booking;
  replayed: boolean;
  payment: {
    booking_id: string;
    amount_cents: number;
    currency: string;
    created_at: string;
    stripe_session_id: string | null;
    state: string;
    checkout_snapshot: { guest_email: string; event_name: string; experience: string; timeslot: string; token: string; app_url: string };
  } | null;
}

export interface BookingDependencies {
  database: BookingDatabase;
  notify?: (booking: Booking, email: string) => Promise<void>;
}

export interface CheckoutDependencies extends BookingDependencies {
  createSession(input: Record<string, unknown>, idempotencyKey: string): Promise<CheckoutSession>;
  retrieveSession(id: string): Promise<CheckoutSession>;
  // A configured, trusted dashboard origin: never derive payment redirects from
  // an arbitrary Origin/Referer header supplied by a caller.
  appUrl: string;
}

export interface WebhookDependencies extends BookingDependencies {
  verifyEvent(body: string, signature: string): Promise<{ type: string; data: { object: CheckoutSession } }>;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
class BookingError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function parseBooking(body: unknown): Record<string, unknown> {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new BookingError("Invalid request", 400);
  const input = body as Record<string, unknown>;
  if ("pending_booking_id" in input) throw new BookingError("Payment finalization is internal only", 403);
  const { token, guest_name, guest_email, experience_id, event_id, timeslot, waitlist, idempotency_key, client_local_date, client_local_time } = input;
  if (typeof token !== "string" || !token || token.length > 100
    || typeof guest_name !== "string" || !guest_name.trim() || guest_name.length > 100
    || typeof guest_email !== "string" || guest_email.length > 255 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest_email.trim())
    || typeof experience_id !== "string" || !uuid.test(experience_id)
    || (event_id !== undefined && (typeof event_id !== "string" || !uuid.test(event_id)))
    || (waitlist !== undefined && typeof waitlist !== "boolean")
    || (timeslot !== undefined && (typeof timeslot !== "string" || !/^\d{2}:\d{2}-\d{2}:\d{2}$/.test(timeslot)))
    || (idempotency_key !== undefined && (typeof idempotency_key !== "string" || !idempotency_key || idempotency_key.length > 200))
    || (client_local_date !== undefined && (typeof client_local_date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(client_local_date)))
    || (client_local_time !== undefined && (typeof client_local_time !== "string" || !/^\d{2}:\d{2}$/.test(client_local_time)))) {
    throw new BookingError("Invalid booking request", 400);
  }
  return { token, guest_name: guest_name.trim(), guest_email: guest_email.trim().toLowerCase(), experience_id, event_id, timeslot, waitlist, idempotency_key, client_local_date, client_local_time };
}

function responseError(error: unknown): Response {
  if (error instanceof BookingError) return errorResponse(error.message, error.status);
  console.error("Booking operation failed", error instanceof Error ? error.message : "Unknown failure");
  return errorResponse("Booking service temporarily unavailable; please retry", 503);
}

async function rpc<T>(database: BookingDatabase, name: string, args: Record<string, unknown>, payment = false): Promise<T> {
  const result = await database.rpc(name, args);
  if (result.error) {
    // A verified payment that cannot be persisted must be retried/reconciled;
    // never acknowledge it as successful or silently orphan a paid customer.
    if (payment) throw new BookingError("Payment could not be finalized; please retry", 503);
    const code = result.error.code;
    if (code === "42501") throw new BookingError(result.error.message, 403);
    if (code === "23505" || code === "23514") throw new BookingError(result.error.message, 409);
    if (code === "22023" || code === "22P02" || code === "22007" || code === "22008") throw new BookingError("Invalid booking request", 400);
    throw new BookingError("Booking service temporarily unavailable; please retry", 503);
  }
  return result.data as T;
}

function methodResponse(req: Request): Response | null {
  if (req.method === "OPTIONS") return optionsResponse();
  return req.method === "POST" ? null : errorResponse("Method not allowed", 405);
}

async function body(req: Request): Promise<unknown> {
  try { return await req.json(); } catch { throw new BookingError("Invalid request body", 400); }
}

export function createBookSlotHandler({ database, notify }: BookingDependencies) {
  return async (req: Request): Promise<Response> => {
    const early = methodResponse(req);
    if (early) return early;
    try {
      const input = parseBooking(await body(req));
      const result = await rpc<Allocation>(database, "allocate_customer_booking", { p_request: { ...input, mode: "free" } });
      if (!result?.booking) throw new Error("Missing booking result");
      if (notify) await notify(result.booking, String(input.guest_email)).catch(() => console.error("Booking confirmation delivery failed"));
      return jsonResponse({ success: true, booking: result.booking });
    } catch (error) { return responseError(error); }
  };
}

export function createCheckoutHandler({ database, createSession, retrieveSession, appUrl }: CheckoutDependencies) {
  return async (req: Request): Promise<Response> => {
    const early = methodResponse(req);
    if (early) return early;
    try {
      const input = parseBooking(await body(req));
      const origin = new URL(appUrl);
      if (origin.protocol !== "https:" && !(origin.protocol === "http:" && ["localhost", "127.0.0.1"].includes(origin.hostname))) {
        throw new Error("Invalid BOOKING_APP_URL");
      }
      const result = await rpc<Allocation>(database, "allocate_customer_booking", { p_request: { ...input, mode: "payment", checkout_origin: origin.origin } });
      const { booking, payment } = result;
      if (!booking || !payment) throw new Error("Missing payment intent");
      if (payment.state !== "pending") throw new BookingError("Booking already paid or expired", 409);
      let session: CheckoutSession;
      if (payment.stripe_session_id) {
        session = await retrieveSession(payment.stripe_session_id);
      } else {
        // Every retry uses identical parameters and a durable server-generated
        // Stripe idempotency key, including a stable expiry from the SQL intent.
        // Stripe requires at least 30 minutes from its own creation time; allow
        // five minutes for transient retries while keeping parameters stable.
        const expiresAt = Math.floor(new Date(payment.created_at).getTime() / 1000) + 35 * 60;
        const snapshot = payment.checkout_snapshot;
        session = await createSession({
          mode: "payment",
          payment_method_types: ["card"],
          customer_email: snapshot.guest_email,
          line_items: [{ price_data: { currency: payment.currency, unit_amount: payment.amount_cents,
            product_data: { name: `${snapshot.event_name} — ${snapshot.experience}`, description: `Timeslot: ${snapshot.timeslot}` } }, quantity: 1 }],
          metadata: { booking_id: booking.booking_id, organization_id: booking.organization_id, event_id: booking.event_id },
          success_url: `${snapshot.app_url}/book/${encodeURIComponent(snapshot.token)}/success?booking_id=${booking.booking_id}&session_id={CHECKOUT_SESSION_ID}`,
          cancel_url: `${snapshot.app_url}/book/${encodeURIComponent(snapshot.token)}/cancel`,
          expires_at: expiresAt,
        }, `booking-checkout:${booking.booking_id}`);
        await rpc(database, "bind_booking_checkout", { p_booking_id: booking.booking_id, p_session_id: session.id }, true);
      }
      if (session.metadata?.booking_id !== booking.booking_id || session.mode !== "payment" || session.status !== "open" || !session.url) {
        throw new BookingError("Checkout is no longer available", 409);
      }
      return jsonResponse({ url: session.url });
    } catch (error) { return responseError(error); }
  };
}

async function finalizeSession(database: BookingDatabase, session: CheckoutSession): Promise<Booking> {
  const bookingId = session.metadata?.booking_id;
  if (!bookingId || !uuid.test(bookingId)) throw new BookingError("Checkout session is missing booking metadata", 403);
  if (session.mode !== "payment" || session.status !== "complete" || session.payment_status !== "paid"
    || !Number.isSafeInteger(session.amount_total) || (session.amount_total ?? 0) <= 0 || session.currency !== "eur") {
    throw new BookingError("Checkout session is not a completed payment", 409);
  }
  const result = await rpc<Booking>(database, "finalize_booking_payment", {
    p_booking_id: bookingId, p_session_id: session.id,
    p_amount_cents: session.amount_total, p_currency: session.currency,
  }, true);
  if (!result?.booking_id) throw new Error("Missing finalized booking");
  return result;
}

export function createVerifyCheckoutHandler({ database, retrieveSession, notify }: Pick<CheckoutDependencies, "database" | "retrieveSession" | "notify">) {
  return async (req: Request): Promise<Response> => {
    const early = methodResponse(req);
    if (early) return early;
    try {
      const input = await body(req) as Record<string, unknown> | null;
      if (!input || typeof input.session_id !== "string" || !/^cs_[A-Za-z0-9_]+$/.test(input.session_id)
        || (input.booking_id !== undefined && (typeof input.booking_id !== "string" || !uuid.test(input.booking_id)))) {
        throw new BookingError("Invalid checkout reference", 400);
      }
      const session = await retrieveSession(input.session_id);
      if (!session.metadata?.booking_id || !uuid.test(session.metadata.booking_id)) {
        throw new BookingError("Checkout session is missing booking metadata", 403);
      }
      if (input.booking_id && input.booking_id !== session.metadata.booking_id) throw new BookingError("Checkout session does not match booking", 403);
      if (session.status === "expired") throw new BookingError("Checkout session expired", 409);
      if (session.payment_status !== "paid") return jsonResponse({ pending: true }, 202);
      const booking = await finalizeSession(database, session);
      if (notify) await notify(booking, booking.guest_email).catch(() => console.error("Booking confirmation delivery failed"));
      return jsonResponse({ booking, finalized: true });
    } catch (error) { return responseError(error); }
  };
}

export function createStripeWebhookHandler({ database, verifyEvent, notify }: WebhookDependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return errorResponse("Method not allowed", 405);
    const signature = req.headers.get("stripe-signature");
    if (!signature) return errorResponse("Missing signature", 400);
    let event: Awaited<ReturnType<WebhookDependencies["verifyEvent"]>>;
    try { event = await verifyEvent(await req.text(), signature); }
    catch { return errorResponse("Invalid signature", 400); }
    try {
      const session = event.data.object;
      if (["checkout.session.completed", "checkout.session.async_payment_succeeded"].includes(event.type)) {
        // Delayed payment methods complete checkout before funds settle. Their
        // async success event, not checkout completion, authorizes fulfillment.
        if (event.type === "checkout.session.completed" && session.payment_status !== "paid") return jsonResponse({ received: true, pending: true });
        const booking = await finalizeSession(database, session);
        if (notify) await notify(booking, booking.guest_email).catch(() => console.error("Booking confirmation delivery failed"));
      } else if (["checkout.session.expired", "checkout.session.async_payment_failed"].includes(event.type)) {
        const bookingId = session.metadata?.booking_id;
        if (!bookingId || !uuid.test(bookingId)) throw new Error("Missing booking metadata");
        await rpc(database, "expire_booking_checkout", { p_booking_id: bookingId, p_session_id: session.id }, true);
      }
      return jsonResponse({ received: true });
    } catch (error) {
      console.error("Stripe fulfillment requires retry", error instanceof Error ? error.message : "Unknown failure");
      return errorResponse("Fulfillment temporarily unavailable; retry required", 503);
    }
  };
}
