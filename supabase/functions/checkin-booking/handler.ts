import { errorResponse, jsonResponse, optionsResponse } from "../_shared/cors.ts";

export interface CheckinRequest {
  booking_code?: string;
  booking_id?: string;
  organization_id?: string;
  event_id?: string;
}

type Row = Record<string, unknown>;
type DatabaseResult = { data: unknown; error: { message: string } | null };
interface Query {
  select(columns: string): Query;
  eq(column: string, value: unknown): Query;
  is(column: string, value: null): Query;
  maybeSingle(): PromiseLike<DatabaseResult>;
}

// A structural boundary keeps handler tests independent of remote SDK imports.
export interface CheckinDatabase {
  from(table: string): {
    select(columns: string): Query;
    update(values: Row): Query;
  };
  rpc(name: string, args: Row): PromiseLike<DatabaseResult>;
}

interface Dependencies {
  database: CheckinDatabase;
  authenticate(token: string, authorization: string): Promise<string | null>;
  anonKey: string;
  now?: () => Date;
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function parseRequest(body: unknown): CheckinRequest | null {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const input = body as Row;
  const result: CheckinRequest = {};
  for (const key of ["booking_id", "booking_code", "organization_id", "event_id"] as const) {
    if (!(key in input)) continue;
    const value = input[key];
    if (typeof value !== "string" || !value.trim()) return null;
    const normalized = value.trim();
    if (key === "booking_code" ? normalized.length > 100 : !uuid.test(normalized)) return null;
    result[key] = normalized;
  }
  return result.booking_id || result.booking_code ? result : null;
}

function identify(query: Query, request: CheckinRequest): Query {
  if (request.booking_id) query = query.eq("id", request.booking_id);
  if (request.booking_code) query = query.eq("booking_code", request.booking_code);
  if (request.event_id) query = query.eq("event_id", request.event_id);
  return query;
}

function eligibilityError(booking: Row): string | null {
  // The baseline schema represents unpaid checkout as payment_pending, with
  // confirmed meaning finalized (or free). Honor explicit payment state when
  // present, without requiring a column absent from baseline migrations.
  if ("payment_status" in booking && !["paid", "not_required"].includes(String(booking.payment_status))) {
    return "Booking payment is not complete";
  }
  if (booking.status === "payment_pending") return "Booking payment is not complete";
  if (booking.status === "cancelled") return "Booking is cancelled";
  if (booking.status === "expired") return "Booking has expired";
  if (booking.status !== "confirmed" && !(booking.status === "checked_in" && booking.checked_in_at)) {
    return "Booking is not eligible for check-in";
  }
  return null;
}

export function createCheckinHandler({ database, authenticate, anonKey, now = () => new Date() }: Dependencies) {
  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return optionsResponse();
    if (req.method !== "POST") return errorResponse("Method not allowed", 405);

    try {
      const authorization = req.headers.get("Authorization") || "";
      const token = authorization.startsWith("Bearer ") ? authorization.slice(7).trim() : "";
      if (!token || token === anonKey) return errorResponse("Unauthorized", 401);
      const userId = await authenticate(token, authorization);
      if (!userId) return errorResponse("Unauthorized", 401);

      let body: unknown;
      try {
        body = await req.json();
      } catch {
        return errorResponse("Invalid request body", 400);
      }
      const request = parseRequest(body);
      if (!request) return errorResponse("Invalid booking ID, code, or organization/event context", 400);

      let organizationId = request.organization_id;
      if (!organizationId) {
        // Compatibility for existing scanners: discover only the tenant and ID;
        // never read guest details or related records before authorization.
        const identity = await identify(database.from("customer_bookings").select("id, organization_id"), request).maybeSingle();
        if (identity.error) return errorResponse("Database error", 500);
        if (!identity.data) return errorResponse("Booking not found", 404);
        const organization = (identity.data as Row).organization_id;
        if (typeof organization !== "string" || !organization) return errorResponse("Unauthorized", 403);
        organizationId = organization;
      }

      // This helper includes hidden platform_owner access (migration 000012).
      const membership = await database.rpc("is_org_member", {
        request_user_id: userId,
        request_organization_id: organizationId,
      });
      if (membership.error) return errorResponse("Database error", 500);
      if (membership.data !== true) return errorResponse("Unauthorized", 403);

      const lookup = await identify(database.from("customer_bookings").select("*")
        .eq("organization_id", organizationId), request).maybeSingle();
      if (lookup.error) return errorResponse("Database error", 500);
      if (!lookup.data) return errorResponse("Booking not found", 404);
      let booking = lookup.data as Row;
      const ineligible = eligibilityError(booking);
      if (ineligible) return errorResponse(ineligible, 409);

      let alreadyCheckedIn = Boolean(booking.checked_in_at);
      if (!alreadyCheckedIn) {
        // One SQL UPDATE is the compare-and-set: concurrent requests cannot
        // replace the winner's timestamp or resurrect a cancelled booking.
        let update = database.from("customer_bookings")
          .update({ checked_in_at: now().toISOString(), status: "checked_in" })
          .eq("id", booking.id)
          .eq("organization_id", organizationId)
          .eq("event_id", booking.event_id)
          .eq("status", "confirmed")
          .is("checked_in_at", null);
        if ("payment_status" in booking) update = update.eq("payment_status", booking.payment_status);
        const changed = await update.select("*").maybeSingle();
        if (changed.error) return errorResponse("Failed to check in", 500);
        if (changed.data) {
          booking = changed.data as Row;
        } else {
          const current = await database.from("customer_bookings").select("*")
            .eq("id", booking.id).eq("organization_id", organizationId)
            .eq("event_id", booking.event_id).maybeSingle();
          if (current.error) return errorResponse("Database error", 500);
          if (!current.data) return errorResponse("Booking changed; please refresh", 409);
          booking = current.data as Row;
          const conflict = eligibilityError(booking);
          if (conflict) return errorResponse(conflict, 409);
          if (!booking.checked_in_at) return errorResponse("Booking changed; please retry", 409);
          alreadyCheckedIn = true;
        }
      }

      // Related rows are both authorized and tenant-filtered. A malformed
      // cross-tenant foreign key can never disclose another tenant's names.
      const related = async (table: string, id: unknown, columns: string): Promise<Row | null> => {
        if (!id) return null;
        const result = await database.from(table).select(columns).eq("id", id)
          .eq("organization_id", organizationId).maybeSingle();
        if (result.error) throw new Error(`Failed to load ${table}`);
        return result.data as Row | null;
      };
      const [experience, pod, event] = await Promise.all([
        related("experiences", booking.experience_id, "name"),
        related("pods", booking.pod_id, "name"),
        related("timeslot_events", booking.event_id, "name, event_date"),
      ]);

      return jsonResponse({
        success: true,
        already_checked_in: alreadyCheckedIn,
        booking: {
          id: booking.id,
          booking_code: booking.booking_code || "",
          guest_name: booking.guest_name,
          timeslot: booking.timeslot,
          experience: experience?.name || "",
          pod: pod?.name || "",
          event_name: event?.name || "",
          event_date: event?.event_date || "",
          checked_in_at: booking.checked_in_at,
        },
      });
    } catch (err) {
      console.error("Check-in error:", err);
      return errorResponse("Internal server error", 500);
    }
  };
}
