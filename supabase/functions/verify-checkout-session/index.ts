import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import Stripe from "https://esm.sh/stripe@17.7.0?target=denonext";
import { createVerifyCheckoutHandler, type BookingDatabase } from "../_shared/booking-backend.ts";
import { bookingNotifier } from "../_shared/booking-notification.ts";

const database = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!) as unknown as BookingDatabase;
const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY")!, {
  apiVersion: "2025-02-24.acacia", httpClient: Stripe.createFetchHttpClient(),
});
Deno.serve(createVerifyCheckoutHandler({
  database, retrieveSession: (id) => stripe.checkout.sessions.retrieve(id),
  notify: bookingNotifier(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!),
}));
