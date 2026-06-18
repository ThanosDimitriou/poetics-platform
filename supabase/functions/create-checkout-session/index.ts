import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@17.7.0?target=denonext";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const body = await req.json();
    const { token, guest_name, guest_email, experience_id, timeslot, event_id, waitlist, client_now } = body;

    // Basic validation
    if (!token || typeof token !== "string" || token.length > 100) {
      return new Response(JSON.stringify({ error: "Invalid token" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!guest_name || typeof guest_name !== "string" || guest_name.trim().length === 0) {
      return new Response(JSON.stringify({ error: "Name is required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!guest_email || !emailRegex.test(guest_email)) {
      return new Response(JSON.stringify({ error: "Invalid email" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (!experience_id) {
      return new Response(JSON.stringify({ error: "Experience is required" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // Validate token
    const { data: tokenRow } = await supabase
      .from("booking_tokens")
      .select("event_id")
      .eq("token", token)
      .eq("is_active", true)
      .single();

    if (!tokenRow) {
      return new Response(JSON.stringify({ error: "Invalid or expired booking link" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Resolve event ID (series support)
    let eventId = tokenRow.event_id;
    if (event_id && event_id !== tokenRow.event_id) {
      const [t, r] = await Promise.all([
        supabase.from("timeslot_events").select("series_id").eq("id", tokenRow.event_id).single(),
        supabase.from("timeslot_events").select("series_id").eq("id", event_id).single(),
      ]);
      if (!t.data?.series_id || !r.data?.series_id || t.data.series_id !== r.data.series_id) {
        return new Response(JSON.stringify({ error: "Invalid event selection" }), {
          status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      eventId = event_id;
    }

    // Fetch event and experience in parallel
    const [eventRes, expRes] = await Promise.all([
      supabase.from("timeslot_events").select("name, event_date, default_ticket_price, requires_prepayment, organization_id").eq("id", eventId).single(),
      supabase.from("experiences").select("name").eq("id", experience_id).single(),
    ]);

    if (!eventRes.data) {
      return new Response(JSON.stringify({ error: "Event not found" }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!eventRes.data.requires_prepayment) {
      return new Response(JSON.stringify({ error: "This event does not require prepayment" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const ticketPrice = eventRes.data.default_ticket_price;
    if (!ticketPrice || ticketPrice <= 0) {
      return new Response(JSON.stringify({ error: "No ticket price configured for this event" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const trimmedName = guest_name.trim().slice(0, 100);
    const trimmedEmail = guest_email.trim().toLowerCase().slice(0, 255);
    const experienceName = expRes.data?.name || "";

    // Create a payment_pending booking record
    const bookingCode = `BK${Date.now().toString(36).toUpperCase().slice(-4)}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const { data: pendingBooking, error: bookingErr } = await supabase
      .from("customer_bookings")
      .insert({
        event_id: eventId,
        guest_name: trimmedName,
        guest_email: trimmedEmail,
        experience_id,
        timeslot: timeslot || "waitlist",
        booking_code: bookingCode,
        status: "payment_pending",
        organization_id: eventRes.data.organization_id || null,
      })
      .select("id")
      .single();

    if (bookingErr || !pendingBooking) {
      console.error("Failed to create pending booking:", bookingErr);
      return new Response(JSON.stringify({ error: "Failed to initiate payment" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Create Stripe Checkout session
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) {
      return new Response(JSON.stringify({ error: "Payment system not configured" }), {
        status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const stripe = new Stripe(stripeKey, {
      apiVersion: "2025-03-31.basil",
      httpClient: Stripe.createFetchHttpClient(),
    });

    // Build success/cancel URLs
    const origin = req.headers.get("origin") || req.headers.get("referer")?.replace(/\/[^/]*$/, "") || "";
    const successUrl = `${origin}/book/${token}/success?booking_id=${pendingBooking.id}&session_id={CHECKOUT_SESSION_ID}`;
    const cancelUrl = `${origin}/book/${token}/cancel`;

    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer_email: trimmedEmail,
      line_items: [
        {
          price_data: {
            currency: "eur",
            unit_amount: Math.round(ticketPrice * 100),
            product_data: {
              name: `${eventRes.data.name} — ${experienceName}`,
              description: timeslot ? `Timeslot: ${timeslot}` : "Next available slot",
            },
          },
          quantity: 1,
        },
      ],
      metadata: {
        booking_id: pendingBooking.id,
        event_id: eventId,
        experience_id,
        timeslot: timeslot || "waitlist",
        guest_name: trimmedName,
        guest_email: trimmedEmail,
        token,
        waitlist: waitlist ? "true" : "false",
        client_now: client_now || "",
      },
      success_url: successUrl,
      cancel_url: cancelUrl,
      expires_at: Math.floor(Date.now() / 1000) + 1800, // 30 minutes from now
    });

    return new Response(JSON.stringify({ url: session.url }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("create-checkout-session error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
