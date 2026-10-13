import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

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
  const [podsResult, assignmentsResult, blockedResult, slotTimesResult] = await Promise.all([
    podsQuery,
    supabase
      .from("timeslot_assignments")
      .select("timeslot, pod_id")
      .eq("event_id", event.id).eq("organization_id", event.organization_id),
    supabase
      .from("timeslot_blocked_slots")
      .select("timeslot, pod_id")
      .eq("event_id", event.id).eq("organization_id", event.organization_id),
    supabase.rpc("booking_event_slot_times", { p_event_id: event.id, p_organization_id: event.organization_id }),
  ]);
  if (podsResult.error || assignmentsResult.error || blockedResult.error || slotTimesResult.error) {
    throw new Error("Unable to load authoritative event availability");
  }

  const pods = podsResult.data || [];
  const totalPods = pods.length;
  const currentPodIds = new Set(pods.map((pod: any) => pod.id));
  const assignments = (assignmentsResult.data || []).filter((row: any) => currentPodIds.has(row.pod_id));
  const blockedSlots = (blockedResult.data || []).filter((row: any) => currentPodIds.has(row.pod_id));

  const slots = (slotTimesResult.data || []) as { timeslot: string; slot_starts_at: string | null; bookable: boolean }[];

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

  return slots.map(({ timeslot: slot, slot_starts_at, bookable }) => {
    const assignedPods = assignmentsBySlot.get(slot);
    const blockedPods = blockedBySlot.get(slot);
    let usedCount = 0;
    if (assignedPods) usedCount += assignedPods.size;
    if (blockedPods) {
      for (const podId of blockedPods) {
        if (!assignedPods?.has(podId)) usedCount++;
      }
    }

    const avail = bookable ? Math.max(0, totalPods - usedCount) : 0;
    return { timeslot: slot, available: avail, total: totalPods, slot_starts_at };
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { token } = await req.json();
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
      .select("event_id, is_active, organization_id")
      .eq("token", token)
      .eq("is_active", true)
      .single();

    if (tokenError || !tokenRow?.organization_id) {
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
      .eq("organization_id", tokenRow.organization_id)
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
        .eq("organization_id", primaryEvent.organization_id)
        .order("event_date", { ascending: true });

      if (seriesEvents && seriesEvents.length > 1) {
        allEvents = seriesEvents;
      }
    }

    // Process ALL events in parallel — each event fetches its own data concurrently
    const dates = await Promise.all(
      allEvents.map(async (event: any) => {
        // Fetch experiences, pods, and availability ALL in parallel
        const eventExpsPromise = supabase.from("event_experiences").select("experience_id").eq("event_id", event.id).eq("organization_id", event.organization_id);
        const eventPodsPromise = supabase.from("event_pods").select("pod_id").eq("event_id", event.id).eq("organization_id", event.organization_id);

        const [eventExpsResult, eventPodsResult] = await Promise.all([eventExpsPromise, eventPodsPromise]);
        if (eventExpsResult.error || eventPodsResult.error) throw new Error("Unable to load event relationships");

        const expIds = eventExpsResult.data?.map((e: any) => e.experience_id) || [];
        const podIds = eventPodsResult.data?.map((p: any) => p.pod_id) || [];

        // Fetch experiences and availability in parallel
        let experiencesQuery = supabase
          .from("experiences")
          .select("id, name, duration_minutes")
          .eq("status", "active")
          .eq("organization_id", event.organization_id)
          .order("sort_order");

        experiencesQuery = experiencesQuery.in("id", expIds);

        const [experiencesResult, availability] = await Promise.all([
          experiencesQuery,
          getEventAvailability(supabase, event, podIds),
        ]);
        if (experiencesResult.error) throw new Error("Unable to load event experiences");

        return {
          event_id: event.id,
          event: {
            name: event.name,
            event_date: event.event_date,
            time_zone: event.time_zone,
            booking_configured: Boolean(event.time_zone),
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
