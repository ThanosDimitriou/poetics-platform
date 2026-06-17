import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { jsonResponse, errorResponse, optionsResponse } from "../_shared/cors.ts";

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PLATFORM_NOTIFICATION_EMAIL = "hello@poeticsvr.com";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();
  if (req.method !== "POST") return errorResponse("Method not allowed", 405);

  try {
    const body = await req.json().catch(() => ({}));
    const email = String(body.email || "").trim().toLowerCase().slice(0, 255);
    const full_name = String(body.full_name || "").trim().slice(0, 120);
    const requested_org_name = body.requested_org_name
      ? String(body.requested_org_name).trim().slice(0, 120)
      : null;
    const message = body.message ? String(body.message).trim().slice(0, 1000) : null;

    if (!EMAIL_RE.test(email)) return errorResponse("Invalid email", 400);
    if (!full_name) return errorResponse("Name is required", 400);

    const admin = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );

    // Dedupe: existing pending request for this email
    const { data: existing } = await admin
      .from("access_requests")
      .select("id, status")
      .ilike("email", email)
      .eq("status", "pending")
      .maybeSingle();

    if (existing) {
      return jsonResponse({ ok: true, deduped: true });
    }

    const { data: inserted, error } = await admin
      .from("access_requests")
      .insert({ email, full_name, requested_org_name, message })
      .select("id")
      .single();

    if (error) {
      console.error("[submit-access-request] insert error", error);
      return errorResponse("Could not save request", 500);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const sendEmail = async (payload: Record<string, unknown>, label: string) => {
      try {
        const res = await fetch(`${supabaseUrl}/functions/v1/send-transactional-email`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${serviceKey}`,
            "apikey": serviceKey,
          },
          body: JSON.stringify(payload),
        });
        if (!res.ok) {
          const text = await res.text().catch(() => "");
          console.warn(`[submit-access-request] ${label} email failed`, res.status, text);
        }
      } catch (e) {
        console.warn(`[submit-access-request] ${label} email threw`, e);
      }
    };

    // Fire-and-forget acknowledgement email to requester
    await sendEmail({
      templateName: "access-request-received",
      recipientEmail: email,
      idempotencyKey: `access-request-ack-${inserted.id}`,
      templateData: { fullName: full_name, requestedOrgName: requested_org_name },
    }, "ack");

    // Notify platform team
    const origin = req.headers.get("origin") || "https://pods.poeticsvr.com";
    const reviewUrl = `${origin}/platform`;
    await sendEmail({
      templateName: "access-request-new",
      recipientEmail: PLATFORM_NOTIFICATION_EMAIL,
      idempotencyKey: `access-request-new-${inserted.id}`,
      templateData: {
        fullName: full_name,
        email,
        requestedOrgName: requested_org_name,
        message,
        reviewUrl,
      },
    }, "platform-notify");

    return jsonResponse({ ok: true, id: inserted.id });
  } catch (e) {
    console.error("[submit-access-request] unexpected", e);
    return errorResponse("Internal server error", 500);
  }
});
