import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { jsonResponse, errorResponse, optionsResponse } from "../_shared/cors.ts";

function genToken(len = 32): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "")
    .slice(0, 50) || "org";
}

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

    // Verify caller is platform owner
    const { data: po } = await admin
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", userData.user.id)
      .eq("role", "platform_owner")
      .maybeSingle();
    if (!po) return errorResponse("Forbidden", 403);

    const body = await req.json().catch(() => ({}));
    const requestId = String(body.request_id || "");
    const mode = String(body.mode || ""); // 'create_org' | 'add_to_org'
    const role = String(body.role || "admin"); // app_role
    if (!requestId) return errorResponse("request_id required", 400);

    const { data: request, error: reqErr } = await admin
      .from("access_requests")
      .select("*")
      .eq("id", requestId)
      .maybeSingle();
    if (reqErr || !request) return errorResponse("Request not found", 404);
    if (request.status !== "pending") return errorResponse("Request already reviewed", 400);

    let organization_id: string;
    let organization_name: string;

    if (mode === "create_org") {
      const orgName = String(body.org_name || request.requested_org_name || "").trim().slice(0, 120);
      if (!orgName) return errorResponse("org_name required", 400);
      const slug = `${slugify(orgName)}-${Math.random().toString(36).slice(2, 6)}`;
      const { data: org, error: orgErr } = await admin
        .from("organizations")
        .insert({ name: orgName, slug })
        .select("id, name")
        .single();
      if (orgErr || !org) {
        console.error("[approve-access-request] org create error", orgErr);
        return errorResponse("Could not create org", 500);
      }
      organization_id = org.id;
      organization_name = org.name;
      // Force role super_admin when creating a new org for the requester
      // (overrides any role passed in body)
    } else if (mode === "add_to_org") {
      organization_id = String(body.organization_id || "");
      if (!organization_id) return errorResponse("organization_id required", 400);
      const { data: org } = await admin
        .from("organizations")
        .select("name")
        .eq("id", organization_id)
        .maybeSingle();
      if (!org) return errorResponse("Organization not found", 404);
      organization_name = org.name;
    } else {
      return errorResponse("Invalid mode", 400);
    }

    const finalRole = mode === "create_org" ? "super_admin" : role;
    const token = genToken(24);
    const expiresAt = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString();

    const { error: invErr } = await admin
      .from("pending_invitations")
      .upsert(
        {
          email: request.email.toLowerCase(),
          organization_id,
          role: finalRole,
          display_name: request.full_name,
          invited_by: userData.user.id,
          token,
          expires_at: expiresAt,
          created_via: "platform",
        },
        { onConflict: "email,organization_id" },
      );
    if (invErr) {
      console.error("[approve-access-request] invite error", invErr);
      return errorResponse("Could not create invitation", 500);
    }

    const origin = req.headers.get("origin") || "https://pods.poeticsvr.com";
    const inviteUrl = `${origin}/invite/${token}`;

    // Mark request approved
    await admin
      .from("access_requests")
      .update({
        status: "approved",
        reviewed_by: userData.user.id,
        reviewed_at: new Date().toISOString(),
        review_notes: body.notes || null,
      })
      .eq("id", requestId);

    // Send approval + invite email
    try {
      await admin.functions.invoke("send-transactional-email", {
        body: {
          templateName: "access-request-approved",
          recipientEmail: request.email,
          idempotencyKey: `access-request-approved-${requestId}`,
          templateData: {
            fullName: request.full_name,
            organizationName: organization_name,
            inviteUrl,
          },
        },
      });
    } catch (e) {
      console.warn("[approve-access-request] approval email failed", e);
    }

    return jsonResponse({ ok: true, organization_id, invite_url: inviteUrl });
  } catch (e) {
    console.error("[approve-access-request] unexpected", e);
    return errorResponse("Internal server error", 500);
  }
});
