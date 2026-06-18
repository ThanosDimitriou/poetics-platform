import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { corsHeaders, optionsResponse, jsonResponse, errorResponse } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();

  try {
    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // JWT auth required
    const authHeader = req.headers.get("Authorization") || "";
    if (!authHeader.startsWith("Bearer ")) {
      return errorResponse("Unauthorized", 401);
    }

    const token = authHeader.replace("Bearer ", "");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    if (!token || token === anonKey) {
      return errorResponse("Unauthorized – no valid session", 401);
    }

    // Validate JWT via getClaims
    const anonClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      anonKey,
      { global: { headers: { Authorization: authHeader } } }
    );
    const { data: claimsData, error: claimsError } = await anonClient.auth.getClaims(token);
    if (claimsError || !claimsData?.claims?.sub) {
      console.error("Auth failed:", claimsError?.message);
      return errorResponse("Unauthorized", 401);
    }

    const userId = claimsData.claims.sub as string;

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return errorResponse("Invalid request body", 400);
    }

    const { booking_code, booking_id } = body as { booking_code?: string; booking_id?: string };

    const normalizedBookingCode = typeof booking_code === "string" ? booking_code.trim() : "";
    const normalizedBookingId = typeof booking_id === "string" ? booking_id.trim() : "";

    if (!normalizedBookingCode && !normalizedBookingId) {
      return errorResponse("Missing booking code or ID", 400);
    }

    // Fetch booking with experience and pod details
    let bookingQuery = supabase
      .from("customer_bookings")
      .select(`
        id, booking_code, guest_name, guest_email, timeslot, status, checked_in_at,
        event_id, pod_id, experience_id, organization_id,
        experiences ( name ),
        pods ( name ),
        timeslot_events ( name, event_date )
      `);

    bookingQuery = normalizedBookingCode
      ? bookingQuery.eq("booking_code", normalizedBookingCode)
      : bookingQuery.eq("id", normalizedBookingId);

    console.log("Querying booking:", { normalizedBookingCode, normalizedBookingId, userId });

    const { data: booking, error: fetchError } = await bookingQuery.maybeSingle();

    if (fetchError) {
      console.error("Fetch error:", JSON.stringify({ message: fetchError.message, details: fetchError.details, hint: fetchError.hint, code: fetchError.code }));
      return errorResponse("Database error", 500);
    }

    if (!booking) {
      console.log("No booking found for code:", normalizedBookingCode, "id:", normalizedBookingId);
      return errorResponse("Booking not found", 404);
    }

    // Verify user belongs to the booking's organization
    if (booking.organization_id) {
      const { data: isMember, error: rpcError } = await supabase.rpc("is_org_member", {
        request_user_id: userId,
        request_organization_id: booking.organization_id,
      });
      if (rpcError) {
        console.error("RPC error:", rpcError.message);
        return errorResponse("Database error", 500);
      }
      if (!isMember) {
        return errorResponse("Unauthorized", 403);
      }
    }

    // Check if already checked in
    if (booking.checked_in_at) {
      return jsonResponse({
        success: true,
        already_checked_in: true,
        booking: {
          id: booking.id,
          booking_code: (booking as any).booking_code || "",
          guest_name: booking.guest_name,
          timeslot: booking.timeslot,
          experience: (booking as any).experiences?.name || "",
          pod: (booking as any).pods?.name || "",
          event_name: (booking as any).timeslot_events?.name || "",
          event_date: (booking as any).timeslot_events?.event_date || "",
          checked_in_at: booking.checked_in_at,
        },
      });
    }

    // Mark as checked in
    const { error: updateError } = await supabase
      .from("customer_bookings")
      .update({ checked_in_at: new Date().toISOString(), status: "checked_in" })
      .eq("id", booking.id);

    if (updateError) {
      console.error("Update error:", updateError.message);
      return errorResponse("Failed to check in", 500);
    }

    return jsonResponse({
      success: true,
      already_checked_in: false,
      booking: {
        id: booking.id,
        booking_code: (booking as any).booking_code || "",
        guest_name: booking.guest_name,
        timeslot: booking.timeslot,
        experience: (booking as any).experiences?.name || "",
        pod: (booking as any).pods?.name || "",
        event_name: (booking as any).timeslot_events?.name || "",
        event_date: (booking as any).timeslot_events?.event_date || "",
        checked_in_at: new Date().toISOString(),
      },
    });
  } catch (err) {
    console.error("Check-in error:", err);
    return errorResponse("Internal server error", 500);
  }
});
