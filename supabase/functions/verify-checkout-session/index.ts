import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@17.7.0?target=denonext";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

type BookingRecord = {
  booking_id: string;
  booking_code: string;
  guest_name: string;
  timeslot: string;
  status: string;
  event_name: string | null;
  event_date: string | null;
  experience: string;
};

function mapBooking(record: any): BookingRecord {
  return {
    booking_id: record.id,
    booking_code: record.booking_code ?? "",
    guest_name: record.guest_name,
    timeslot: record.timeslot,
    status: record.status,
    event_name: record.timeslot_events?.name ?? null,
    event_date: record.timeslot_events?.event_date ?? null,
    experience: record.experiences?.name ?? "",
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { booking_id, session_id } = await req.json();

    // Guest PII is only returned after proving possession of a PAID Stripe
    // checkout session. A raw booking_id (which leaks into browser history /
    // server logs via the success URL) is NOT sufficient on its own.
    if (!session_id || typeof session_id !== "string") {
      return new Response(JSON.stringify({ error: "Missing session reference" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");

    if (!stripeKey) {
      return new Response(JSON.stringify({ error: "Payment system not configured" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(supabaseUrl, serviceKey);
    const stripe = new Stripe(stripeKey, {
      apiVersion: "2025-03-31.basil",
      httpClient: Stripe.createFetchHttpClient(),
    });

    const fetchBooking = async (id: string) => {
      const { data, error } = await supabase
        .from("customer_bookings")
        .select(`
          guest_name,
          timeslot,
          status,
          booking_code,
          experiences ( name ),
          timeslot_events ( name, event_date )
        `)
        .eq("id", id)
        .maybeSingle();

      return { data, error };
    };

    // Retrieve and validate the Stripe session — this is the authorization gate.
    const session = await stripe.checkout.sessions.retrieve(session_id);
    const meta = session.metadata || {};

    // Bind the lookup to the session's own metadata. The booking_id in the
    // request is only honored when it matches the session, preventing PII
    // harvesting with an arbitrary booking UUID.
    const resolvedBookingId =
      meta.booking_id || (typeof booking_id === "string" ? booking_id : undefined);

    if (!resolvedBookingId) {
      return new Response(JSON.stringify({ error: "Checkout session is missing booking metadata" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (meta.booking_id && booking_id && booking_id !== meta.booking_id) {
      return new Response(JSON.stringify({ error: "Checkout session does not match booking" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Only paid sessions may reveal booking details.
    if (session.payment_status !== "paid") {
      return new Response(JSON.stringify({ pending: true }), {
        status: 202,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Payment confirmed — caller is authorized to view this booking.
    let bookingLookup = await fetchBooking(resolvedBookingId);
    if (bookingLookup.data && bookingLookup.data.status !== "payment_pending") {
      return new Response(JSON.stringify({ booking: mapBooking(bookingLookup.data), finalized: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const bookRes = await fetch(`${supabaseUrl}/functions/v1/book-slot`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        token: meta.token,
        guest_name: meta.guest_name,
        guest_email: meta.guest_email,
        experience_id: meta.experience_id,
        timeslot: meta.waitlist === "true" ? undefined : meta.timeslot,
        event_id: meta.event_id,
        waitlist: meta.waitlist === "true",
        client_now: meta.client_now || new Date().toISOString(),
        pending_booking_id: resolvedBookingId,
      }),
    });

    if (!bookRes.ok) {
      const errData = await bookRes.json().catch(() => ({}));
      return new Response(JSON.stringify({ error: errData.error || "Failed to finalize booking" }), {
        status: bookRes.status || 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const finalizedBooking = await fetchBooking(resolvedBookingId);
    if (!finalizedBooking.data) {
      return new Response(JSON.stringify({ error: "Booking finalized but could not be loaded" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ booking: mapBooking(finalizedBooking.data), finalized: true }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    console.error("verify-checkout-session error:", err);
    return new Response(JSON.stringify({ error: "Internal server error" }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
