import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createBookSlotHandler, type BookingDatabase } from "../_shared/booking-backend.ts";
import { bookingNotifier } from "../_shared/booking-notification.ts";

const url = Deno.env.get("SUPABASE_URL")!;
const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const database = createClient(url, key) as unknown as BookingDatabase;
Deno.serve(createBookSlotHandler({
  database,
  notify: bookingNotifier(url, key),
}));
