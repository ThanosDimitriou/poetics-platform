import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

function generateTimeslots(startTime: string, endTime: string, duration: number): string[] {
  const [startH, startM] = startTime.split(":").map(Number);
  const [endH, endM] = endTime.split(":").map(Number);
  const startMinutes = startH * 60 + startM;
  let endMinutes = endH * 60 + endM;
  if (endMinutes <= startMinutes) endMinutes += 24 * 60;

  const slots: string[] = [];
  for (let t = startMinutes; t + duration <= endMinutes; t += duration) {
    const sh = Math.floor((t % (24 * 60)) / 60).toString().padStart(2, "0");
    const sm = ((t % (24 * 60)) % 60).toString().padStart(2, "0");
    const et = t + duration;
    const eh = Math.floor((et % (24 * 60)) / 60).toString().padStart(2, "0");
    const em = ((et % (24 * 60)) % 60).toString().padStart(2, "0");
    slots.push(`${sh}:${sm}-${eh}:${em}`);
  }
  return slots;
}

async function getEventAvailability(supabase: any, event: any, podIds: string[]) {
  // Build pods query — filter by org so we never count pods from other orgs
  let podsQuery = supabase
    .from("pods")
    .select("id, name, sort_order")
    .eq("organization_id", event.organization_id)
    .order("sort_order");
  if (podIds.length > 0) {
    podsQuery = podsQuery.in("id", podIds);
  }

  // Query pods, assignments, and blocked slots ALL in parallel
  // Use event_id index directly on assignments — no need to fetch reservation IDs first
  const [podsResult, assignmentsResult, blockedResult] = await Promise.all([
    podsQuery,
    supabase
      .from("timeslot_assignments")
      .select("timeslot, pod_id")
      .eq("event_id", event.id),
    supabase
      .from("timeslot_blocked_slots")
      .select("timeslot, pod_id")
      .eq("event_id", event.id),
  ]);

  const pods = podsResult.data || [];
  const totalPods = pods.length;
  const currentPodIds = new Set(pods.map((pod: any) => pod.id));
  const assignments = (assignmentsResult.data || []).filter((row: any) => currentPodIds.has(row.pod_id));
  const blockedSlots = (blockedResult.data || []).filter((row: any) => currentPodIds.has(row.pod_id));

  const slots = generateTimeslots(event.start_time, event.end_time, event.slot_duration_minutes);

  // Pre-index by timeslot for O(1) lookup
  const assignmentsBySlot = new Map<string, Set<string>>();
  for (const a of assignments) {
    if (!assignmentsBySlot.has(a.timeslot)) assignmentsBySlot.set(a.timeslot, new Set());
    assignmentsBySlot.get(a.timeslot)!.add(a.pod_id);
  }
  const blockedBySlot = new Map<string, Set<string>>();
  for (const b of blockedSlots) {
    if (!blockedBySlot.has(b.timeslot)) blockedBySlot.set(b.timeslot, new Set());
    blockedBySlot.get(b.timeslot)!.add(b.pod_id);
  }

  // Determine if we should filter past slots (event is today).
  // Prefer explicit client local time (sent by browser) over server-side UTC parsing,
  // since times are stored in the event's local timezone.
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  const isToday = event.event_date === todayStr;

  let currentMinutes = -1;
  if (isToday) {
    if (event.clientLocalTime && /^\d{2}:\d{2}$/.test(event.clientLocalTime)) {
      const [h, m] = event.clientLocalTime.split(":").map(Number);
      currentMinutes = h * 60 + m;
    } else {
      currentMinutes = now.getHours() * 60 + now.getMinutes();
    }
  }

  return slots.map((slot) => {
    const assignedPods = assignmentsBySlot.get(slot);
    const blockedPods = blockedBySlot.get(slot);
    let usedCount = 0;
    if (assignedPods) usedCount += assignedPods.size;
    if (blockedPods) {
      for (const podId of blockedPods) {
        if (!assignedPods?.has(podId)) usedCount++;
      }
    }

    // Mark past slots as having 0 availability
    let avail = Math.max(0, totalPods - usedCount);
    if (isToday) {
      const [slotStartStr] = slot.split("-");
      const [sh, sm] = slotStartStr.split(":").map(Number);
      const slotStartMinutes = sh * 60 + sm;
      if (slotStartMinutes <= currentMinutes) {
        avail = 0;
      }
    }

    return { timeslot: slot, available: avail, total: totalPods };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { token, client_local_time } = await req.json();
    if (!token || typeof token !== "string" || token.length > 100) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Look up token (uses idx_booking_tokens_active partial index)
    const { data: tokenRow, error: tokenError } = await supabase
      .from("booking_tokens")
      .select("event_id, is_active")
      .eq("token", token)
      .eq("is_active", true)
      .single();

    if (tokenError || !tokenRow) {
      return new Response(
        JSON.stringify({ error: "Invalid or expired booking link" }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const eventId = tokenRow.event_id;

    // Fetch primary event
    const { data: primaryEvent, error: eventError } = await supabase
      .from("timeslot_events")
      .select("*, requires_prepayment, default_ticket_price")
      .eq("id", eventId)
      .single();

    if (eventError || !primaryEvent) {
      return new Response(JSON.stringify({ error: "Event not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Fetch series events if applicable
    let allEvents = [primaryEvent];
    if (primaryEvent.series_id) {
      const { data: seriesEvents } = await supabase
        .from("timeslot_events")
        .select("*")
        .eq("series_id", primaryEvent.series_id)
        .order("event_date", { ascending: true });

      if (seriesEvents && seriesEvents.length > 1) {
        allEvents = seriesEvents;
      }
    }

    // Process ALL events in parallel — each event fetches its own data concurrently
    const dates = await Promise.all(
      allEvents.map(async (event: any) => {
        // Fetch experiences, pods, and availability ALL in parallel
        const eventExpsPromise = supabase.from("event_experiences").select("experience_id").eq("event_id", event.id);
        const eventPodsPromise = supabase.from("event_pods").select("pod_id").eq("event_id", event.id);

        const [eventExpsResult, eventPodsResult] = await Promise.all([eventExpsPromise, eventPodsPromise]);

        const expIds = eventExpsResult.data?.map((e: any) => e.experience_id) || [];
        const podIds = eventPodsResult.data?.map((p: any) => p.pod_id) || [];

        // Fetch experiences and availability in parallel
        let experiencesQuery = supabase
          .from("experiences")
          .select("id, name, duration_minutes")
          .eq("status", "active")
          .eq("organization_id", event.organization_id)
          .order("sort_order");

        if (expIds.length > 0) {
          experiencesQuery = experiencesQuery.in("id", expIds);
        }

        const [experiencesResult, availability] = await Promise.all([
          experiencesQuery,
          getEventAvailability(supabase, { ...event, clientLocalTime: client_local_time }, podIds),
        ]);

        return {
          event_id: event.id,
          event: {
            name: event.name,
            event_date: event.event_date,
            start_time: event.start_time,
            end_time: event.end_time,
            slot_duration_minutes: event.slot_duration_minutes,
            booking_mode: event.booking_mode || 'timeslot',
            status: event.status,
            requires_prepayment: event.requires_prepayment || false,
            default_ticket_price: event.default_ticket_price || 0,
          },
          experiences: experiencesResult.data || [],
          availability,
        };
      })
    );

    const primaryData = dates.find((d) => d.event_id === eventId) || dates[0];

    return new Response(
      JSON.stringify({
        event: primaryData.event,
        experiences: primaryData.experiences,
        availability: primaryData.availability,
        is_series: allEvents.length > 1,
        series_name: primaryEvent.series_name || null,
        dates,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
