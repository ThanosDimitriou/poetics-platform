import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { optionsResponse, jsonResponse, errorResponse } from "../_shared/cors.ts";
import { validateBookingInputs } from "../_shared/validation.ts";
import { generateTimeslots } from "../_shared/timeslots.ts";

async function resolveEventId(supabase: any, tokenEventId: string, requestedEventId?: string): Promise<{ eventId: string; error?: string }> {
  if (!requestedEventId || requestedEventId === tokenEventId) {
    return { eventId: tokenEventId };
  }
  const [tokenEventRes, requestedEventRes] = await Promise.all([
    supabase.from("timeslot_events").select("series_id").eq("id", tokenEventId).single(),
    supabase.from("timeslot_events").select("series_id").eq("id", requestedEventId).single(),
  ]);
  if (!tokenEventRes.data?.series_id || !requestedEventRes.data?.series_id ||
      tokenEventRes.data.series_id !== requestedEventRes.data.series_id) {
    return { eventId: "", error: "Invalid event selection" };
  }
  return { eventId: requestedEventId };
}

function sendConfirmationEmail(supabaseUrl: string, serviceKey: string, data: any) {
  fetch(`${supabaseUrl}/functions/v1/send-booking-confirmation`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${serviceKey}` },
    body: JSON.stringify(data),
  }).catch((err) => console.error("Failed to send confirmation email", err));
}

async function getEventPodIds(supabase: any, eventId: string, organizationId?: string): Promise<string[]> {
  const { data: eventPods } = await supabase.from("event_pods").select("pod_id").eq("event_id", eventId);
  const podIds = eventPods?.map((p: any) => p.pod_id) || [];

  let podsQuery = supabase.from("pods").select("id").order("sort_order");
  // Always filter by org to avoid counting pods from other organizations
  if (organizationId) podsQuery = podsQuery.eq("organization_id", organizationId);
  if (podIds.length > 0) podsQuery = podsQuery.in("id", podIds);
  const { data: pods } = await podsQuery;
  return pods?.map((p: any) => p.id) || [];
}

interface BookingContext {
  supabase: any;
  eventId: string;
  organizationId: string | null;
  trimmedName: string;
  trimmedEmail: string;
  experienceId: string;
  filmName: string;
  eventDate: string | null;
  eventName: string | null;
  pendingBookingId?: string;
  clientLocalDate?: string | null;
  clientLocalTime?: string | null;
}

async function createBooking(ctx: BookingContext, timeslot: string, podId: string, autoCheckIn = false) {
  const { supabase, eventId, organizationId, trimmedName, trimmedEmail, experienceId, filmName, eventDate, eventName, pendingBookingId, clientLocalDate, clientLocalTime } = ctx;

  const { data: reservation, error: resError } = await supabase
    .from("timeslot_reservations")
    .insert({ event_id: eventId, guest_name: trimmedName, film: filmName, organization_id: organizationId })
    .select("id")
    .single();

  if (resError || !reservation) return { error: "Failed to create booking", status: 500 };

  let assignmentError: any = null;
  let finalizedBooking: { id: string; booking_code: string } | null = null;
  const assignRow = { reservation_id: reservation.id, pod_id: podId, timeslot, event_id: eventId, organization_id: organizationId };

  if (pendingBookingId) {
    const bookingUpdate: any = {
      reservation_id: reservation.id, pod_id: podId, timeslot,
      status: autoCheckIn ? "checked_in" : "confirmed",
    };
    if (autoCheckIn) bookingUpdate.checked_in_at = new Date().toISOString();
    if (clientLocalDate) bookingUpdate.client_local_date = clientLocalDate;
    if (clientLocalTime) bookingUpdate.client_local_time = clientLocalTime;

    const [assignResult, bookingUpdateResult] = await Promise.all([
      supabase.from("timeslot_assignments").insert(assignRow),
      supabase.from("customer_bookings").update(bookingUpdate)
        .eq("id", pendingBookingId).eq("status", "payment_pending")
        .select("id, booking_code").maybeSingle(),
    ]);
    assignmentError = assignResult.error || bookingUpdateResult.error;
    finalizedBooking = bookingUpdateResult.data;
    if (!assignmentError && !finalizedBooking) {
      assignmentError = new Error("Pending booking could not be finalized");
    }
  } else {
    // Generate a unique booking code
    const bookingCode = `BK${Date.now().toString(36).toUpperCase().slice(-4)}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const bookingRecord: any = {
      event_id: eventId, reservation_id: reservation.id,
      guest_name: trimmedName, guest_email: trimmedEmail,
      experience_id: experienceId, pod_id: podId, timeslot,
      booking_code: bookingCode,
      status: autoCheckIn ? "checked_in" : "confirmed",
      organization_id: organizationId,
    };
    if (autoCheckIn) bookingRecord.checked_in_at = new Date().toISOString();
    if (clientLocalDate) bookingRecord.client_local_date = clientLocalDate;
    if (clientLocalTime) bookingRecord.client_local_time = clientLocalTime;

    const [assignResult, bookingInsertResult] = await Promise.all([
      supabase.from("timeslot_assignments").insert(assignRow),
      supabase.from("customer_bookings").insert(bookingRecord).select("id, booking_code").single(),
    ]);
    assignmentError = assignResult.error || bookingInsertResult.error;
    finalizedBooking = bookingInsertResult.data;
  }

  if (assignmentError || !finalizedBooking) {
    await Promise.all([
      supabase.from("timeslot_reservations").delete().eq("id", reservation.id),
      supabase.from("timeslot_assignments").delete().eq("reservation_id", reservation.id),
    ]);
    return { error: "Slot was just taken. Please try again.", status: 409 };
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  sendConfirmationEmail(supabaseUrl, serviceKey, {
    guest_name: trimmedName, guest_email: trimmedEmail,
    experience: filmName, timeslot,
    event_date: eventDate, event_name: eventName,
    booking_id: finalizedBooking.id,
    booking_code: finalizedBooking.booking_code,
  });

  return {
    success: true,
    booking: {
      booking_id: finalizedBooking.id,
      booking_code: finalizedBooking.booking_code,
      guest_name: trimmedName,
      timeslot,
      experience: filmName,
      event_date: eventDate,
      event_name: eventName,
    },
  };
}

async function handleWaitlist(supabase: any, ctx: BookingContext, allPodIds: string[], eventData: any, clientNow?: string, clientLocalTime?: string, clientLocalDate?: string) {
  const { slots: allSlots, startMinutes, endMinutes } = generateTimeslots(eventData.start_time, eventData.end_time, eventData.slot_duration_minutes);

  const [blockedAllRes, assignmentsAllRes] = await Promise.all([
    supabase.from("timeslot_blocked_slots").select("timeslot, pod_id").eq("event_id", ctx.eventId).in("pod_id", allPodIds),
    supabase.from("timeslot_assignments").select("timeslot, pod_id").eq("event_id", ctx.eventId).in("pod_id", allPodIds),
  ]);

  const usedBySlot = new Map<string, Set<string>>();
  for (const row of [...(blockedAllRes.data || []), ...(assignmentsAllRes.data || [])]) {
    if (!usedBySlot.has(row.timeslot)) usedBySlot.set(row.timeslot, new Set());
    usedBySlot.get(row.timeslot)!.add(row.pod_id);
  }

  // Determine "now" in the event's local timezone.
  // Prefer explicit client local time/date (sent by browser) over server-side parsing
  // of an ISO string, which would otherwise resolve to UTC on Deno Deploy.
  let nowTotalMinutes: number;
  let sameDayAsEvent = true;

  if (clientLocalTime && /^\d{2}:\d{2}$/.test(clientLocalTime)) {
    const [h, m] = clientLocalTime.split(":").map(Number);
    nowTotalMinutes = h * 60 + m;
    if (clientLocalDate && eventData.event_date) {
      sameDayAsEvent = clientLocalDate === eventData.event_date;
    }
  } else {
    const now = clientNow ? new Date(clientNow) : new Date();
    nowTotalMinutes = now.getHours() * 60 + now.getMinutes();
  }

  // If the booking is happening on a different day than the event,
  // do not filter by current time — start from the first slot.
  const filterByNow = sameDayAsEvent;

  for (const slot of allSlots) {
    const [sH, sM] = slot.split("-")[0].split(":").map(Number);
    let slotStartTotal = sH * 60 + sM;
    if (endMinutes > 24 * 60 && slotStartTotal < startMinutes % (24 * 60)) slotStartTotal += 24 * 60;

    let nowAdjusted = nowTotalMinutes;
    if (endMinutes > 24 * 60 && nowTotalMinutes < startMinutes % (24 * 60)) nowAdjusted += 24 * 60;
    // Skip slots whose start time is already in the past — pick the next upcoming slot.
    if (filterByNow && slotStartTotal < nowAdjusted) continue;

    const used = usedBySlot.get(slot) || new Set();
    const available = allPodIds.find((id: string) => !used.has(id));
    if (available) {
      console.info(`[walk-in] eventId=${ctx.eventId} now=${nowTotalMinutes}min sameDay=${sameDayAsEvent} → assigned slot=${slot}`);
      return createBooking(ctx, slot, available, true);
    }
  }

  return { error: "No available slots remaining. The event is fully booked.", status: 409 };
}

async function handleTimeslot(supabase: any, ctx: BookingContext, allPodIds: string[], timeslot: string) {
  const [blockedRes, assignmentsRes] = await Promise.all([
    supabase.from("timeslot_blocked_slots").select("pod_id").eq("event_id", ctx.eventId).eq("timeslot", timeslot).in("pod_id", allPodIds),
    supabase.from("timeslot_assignments").select("pod_id").eq("event_id", ctx.eventId).eq("timeslot", timeslot).in("pod_id", allPodIds),
  ]);

  const usedPods = new Set<string>();
  (blockedRes.data || []).forEach((b: any) => usedPods.add(b.pod_id));
  (assignmentsRes.data || []).forEach((a: any) => usedPods.add(a.pod_id));

  const availablePod = allPodIds.find((id: string) => !usedPods.has(id));
  if (!availablePod) {
    return { error: "This timeslot is fully booked. Please choose another time.", status: 409 };
  }

  return createBooking(ctx, timeslot, availablePod);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();

  try {
    const body = await req.json();
    const validationError = validateBookingInputs(body);
    if (validationError) return errorResponse(validationError, 400);

    const { token, guest_name, guest_email, experience_id, timeslot: requestedTimeslot, event_id: requestedEventId, waitlist, client_now, client_local_time, client_local_date, pending_booking_id } = body;
    const trimmedName = guest_name.trim().slice(0, 100);
    const trimmedEmail = guest_email.trim().toLowerCase().slice(0, 255);

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Validate token
    const { data: tokenRow } = await supabase
      .from("booking_tokens").select("event_id")
      .eq("token", token).eq("is_active", true).single();
    if (!tokenRow) return errorResponse("Invalid or expired booking link", 404);

    // Resolve event ID (multi-day series)
    const { eventId, error: eventError } = await resolveEventId(supabase, tokenRow.event_id, requestedEventId);
    if (eventError) return errorResponse(eventError, 400);

    // Parallel fetch: experience, event, pods
    const [experienceRes, eventRes] = await Promise.all([
      supabase.from("experiences").select("name").eq("id", experience_id).single(),
      supabase.from("timeslot_events").select("event_date, name, start_time, end_time, slot_duration_minutes, booking_mode, organization_id").eq("id", eventId).single(),
    ]);

    if (!eventRes.data) return errorResponse("Event not found", 404);
    const allPodIds = await getEventPodIds(supabase, eventId, eventRes.data.organization_id);

    if (allPodIds.length === 0) return errorResponse("No pods available", 400);

    const isWaitlist = waitlist || eventRes.data?.booking_mode === "waitlist";
    const ctx: BookingContext = {
      supabase, eventId, trimmedName, trimmedEmail,
      organizationId: eventRes.data?.organization_id || null,
      experienceId: experience_id,
      filmName: experienceRes.data?.name || "",
      eventDate: eventRes.data?.event_date || null,
      eventName: eventRes.data?.name || null,
      pendingBookingId: pending_booking_id,
      clientLocalDate: client_local_date || null,
      clientLocalTime: client_local_time || null,
    };

    let result: any;
    if (isWaitlist) {
      if (!eventRes.data) return errorResponse("Event not found", 404);
      result = await handleWaitlist(supabase, ctx, allPodIds, eventRes.data, client_now, client_local_time, client_local_date);
    } else {
      result = await handleTimeslot(supabase, ctx, allPodIds, requestedTimeslot);
    }

    if ("error" in result) return errorResponse(result.error, result.status);
    return jsonResponse(result);
  } catch (err) {
    console.error("book-slot error:", err);
    return errorResponse("Internal server error", 500);
  }
});
