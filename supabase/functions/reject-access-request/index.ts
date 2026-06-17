import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { jsonResponse, errorResponse, optionsResponse } from "../_shared/cors.ts";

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
    const { data: userData } = await userClient.auth.getUser();
    if (!userData?.user) return errorResponse("Unauthorized", 401);

    const admin = createClient(supabaseUrl, serviceKey);
    const { data: po } = await admin
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", userData.user.id)
      .maybeSingle();
    if (!po) return errorResponse("Forbidden", 403);

    const body = await req.json().catch(() => ({}));
    const requestId = String(body.request_id || "");
    const notes = body.notes ? String(body.notes).slice(0, 500) : null;
    if (!requestId) return errorResponse("request_id required", 400);

    const { data: request } = await admin
      .from("access_requests")
      .select("email, full_name")
      .eq("id", requestId)
      .maybeSingle();

    const { error } = await admin
      .from("access_requests")
      .update({
        status: "rejected",
        reviewed_by: userData.user.id,
        reviewed_at: new Date().toISOString(),
        review_notes: notes,
      })
      .eq("id", requestId)
      .eq("status", "pending");

    if (error) {
      console.error("[reject-access-request] update error", error);
      return errorResponse("Could not reject request", 500);
    }

    if (request?.email) {
      try {
        await admin.functions.invoke("send-transactional-email", {
          body: {
            templateName: "access-request-rejected",
            recipientEmail: request.email,
            idempotencyKey: `access-request-rejected-${requestId}`,
            templateData: { fullName: request.full_name, reviewNotes: notes },
          },
        });
      } catch (e) {
        console.warn("[reject-access-request] email failed", e);
      }
    }

    return jsonResponse({ ok: true });
  } catch (e) {
    console.error("[reject-access-request] unexpected", e);
    return errorResponse("Internal server error", 500);
  }
});
