import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { createCheckinHandler, type CheckinDatabase } from "./handler.ts";

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
const database = createClient(supabaseUrl, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

Deno.serve(createCheckinHandler({
  // Bound the SDK's recursive query-builder types at the hermetic handler seam.
  database: database as unknown as CheckinDatabase,
  anonKey,
  authenticate: async (token, authorization) => {
    const client = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authorization } },
    });
    const { data, error } = await client.auth.getClaims(token);
    return !error && typeof data?.claims?.sub === "string" ? data.claims.sub : null;
  },
}));
