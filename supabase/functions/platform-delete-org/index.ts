import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { jsonResponse, errorResponse, optionsResponse } from "../_shared/cors.ts";

// Tables that hold org-scoped data. Order is not critical (no FK cascade),
// but listed roughly leaf-first for clarity.
const ORG_SCOPED_TABLES = [
  "timeslot_assignments",
  "timeslot_blocked_slots",
  "timeslot_reservations",
  "customer_bookings",
  "booking_tokens",
  "event_pods",
  "event_experiences",
  "timeslot_events",
  "experiences",
  "setup_requests",
  "pod_device_commands",
  "pod_device_telemetry",
  "pod_devices",
  "pods",
  "app_settings",
  "pending_invitations",
  "organization_members",
];

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return errorResponse("Missing authorization", 401);

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await userClient.auth.getUser();
    if (userErr || !userData?.user) return errorResponse("Unauthorized", 401);

    const admin = createClient(supabaseUrl, serviceKey);

    const { data: po } = await admin
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", userData.user.id)
      .eq("role", "platform_owner")
      .maybeSingle();
    if (!po) return errorResponse("Forbidden", 403);

    const body = await req.json().catch(() => ({}));
    const organizationId = String(body.organization_id || "").trim();
    const confirmName = String(body.confirm_name || "").trim();
    if (!organizationId) return errorResponse("organization_id required", 400);

    const { data: org, error: orgErr } = await admin
      .from("organizations")
      .select("id, name")
      .eq("id", organizationId)
      .maybeSingle();
    if (orgErr || !org) return errorResponse("Organization not found", 404);

    if (confirmName !== org.name) {
      return errorResponse(
        `Type the organization name exactly to confirm (expected "${org.name}").`,
        400,
      );
    }

    // Wipe org-scoped data, then the org itself.
    const errors: string[] = [];
    for (const table of ORG_SCOPED_TABLES) {
      const { error } = await admin
        .from(table)
        .delete()
        .eq("organization_id", organizationId);
      if (error) {
        console.error(`[platform-delete-org] ${table}`, error);
        errors.push(`${table}: ${error.message}`);
      }
    }

    const { error: delOrgErr } = await admin
      .from("organizations")
      .delete()
      .eq("id", organizationId);
    if (delOrgErr) {
      console.error("[platform-delete-org] organizations", delOrgErr);
      return errorResponse("Failed to delete organization", 500);
    }

    return jsonResponse({ ok: true, deleted: org.name, warnings: errors });
  } catch (e) {
    console.error("[platform-delete-org] unexpected", e);
    return errorResponse("Internal server error", 500);
  }
});
