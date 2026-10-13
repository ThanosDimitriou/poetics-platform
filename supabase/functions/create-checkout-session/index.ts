import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@17.7.0?target=denonext";
import { createCheckoutHandler, type BookingDatabase } from "../_shared/booking-backend.ts";

const database = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!) as unknown as BookingDatabase;
const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2025-02-24.acacia", httpClient: Stripe.createFetchHttpClient(),
});
Deno.serve(createCheckoutHandler({
  database,
  appUrl: Deno.env.get("BOOKING_APP_URL") || "",
  createSession: (input, idempotencyKey) => stripe.checkout.sessions.create(input as Stripe.Checkout.SessionCreateParams, { idempotencyKey }),
  retrieveSession: (id) => stripe.checkout.sessions.retrieve(id),
}));
