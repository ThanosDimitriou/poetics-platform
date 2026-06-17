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

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  const webhookSecret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!stripeKey || !webhookSecret) {
    console.error("Missing Stripe configuration");
    return new Response("Server configuration error", { status: 500 });
  }

  const stripe = new Stripe(stripeKey, {
    apiVersion: "2025-03-31.basil",
    httpClient: Stripe.createFetchHttpClient(),
  });
  const cryptoProvider = Stripe.createSubtleCryptoProvider();
  const signature = req.headers.get("Stripe-Signature") ?? req.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing signature", { status: 400 });
  }

  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(body, signature, webhookSecret, undefined, cryptoProvider);
  } catch (err) {
    console.error("Webhook signature verification failed:", err);
    return new Response("Invalid signature", { status: 400 });
  }

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
  );

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    const meta = session.metadata || {};
    const bookingId = meta.booking_id;
    const eventId = meta.event_id;
    const experienceId = meta.experience_id;
    const timeslot = meta.timeslot;
    const guestName = meta.guest_name;
    const guestEmail = meta.guest_email;
    const token = meta.token;
    const isWaitlist = meta.waitlist === "true";
    const clientNow = meta.client_now;

    if (!bookingId || !eventId) {
      console.error("Missing metadata in checkout session");
      return new Response("OK", { status: 200 });
    }

    try {
      // Call book-slot to finalize the booking
      const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
      const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

      const bookRes = await fetch(`${supabaseUrl}/functions/v1/book-slot`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${serviceKey}`,
        },
        body: JSON.stringify({
          token,
          guest_name: guestName,
          guest_email: guestEmail,
          experience_id: experienceId,
          timeslot: isWaitlist ? undefined : timeslot,
          event_id: eventId,
          waitlist: isWaitlist,
          client_now: clientNow || new Date().toISOString(),
          // Signal that this is from a paid checkout — book-slot will update existing pending booking
          pending_booking_id: bookingId,
        }),
      });

      if (!bookRes.ok) {
        const errData = await bookRes.json().catch(() => ({}));
        console.error("book-slot failed after payment:", errData);
        // Still return 200 to Stripe — we'll handle the refund manually if needed
      } else {
        console.log("Booking finalized after payment:", bookingId, event.id);
      }
    } catch (err) {
      console.error("Error finalizing booking after payment:", err);
    }

    return new Response("OK", { status: 200 });
  }

  if (event.type === "checkout.session.expired") {
    const session = event.data.object as Stripe.Checkout.Session;
    const bookingId = session.metadata?.booking_id;

    if (bookingId) {
      // Clean up the payment_pending record
      const { error } = await supabase
        .from("customer_bookings")
        .delete()
        .eq("id", bookingId)
        .eq("status", "payment_pending");

      if (error) {
        console.error("Failed to clean up expired booking:", error);
      } else {
        console.log("Cleaned up expired payment_pending booking:", bookingId);
      }
    }

    return new Response("OK", { status: 200 });
  }

  // Ignore other event types
  return new Response("OK", { status: 200 });
});
