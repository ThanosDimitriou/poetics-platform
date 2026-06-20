import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { jsonResponse, errorResponse, optionsResponse } from "../_shared/cors.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return optionsResponse();

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    const body = await req.json().catch(() => ({}));
    const token = String(body.token || "").trim();
    const action = String(body.action || "accept"); // 'lookup' | 'accept'
    if (!token || token.length > 100) return errorResponse("Invalid token", 400);

    const { data: invite, error: invErr } = await admin
      .from("pending_invitations")
      .select("id, email, organization_id, role, display_name, expires_at, claimed_at, organizations(name)")
      .eq("token", token)
      .maybeSingle();

    if (invErr || !invite) return errorResponse("Invitation not found", 404);

    // For lookup, treat an already-claimed invite as a non-error "already
    // accepted" state so the UI can show a friendly "you already have access"
    // message instead of a scary error screen.
    if (action === "lookup") {
      if (invite.claimed_at) {
        return jsonResponse({
          already_claimed: true,
          email: invite.email,
          role: invite.role,
          display_name: invite.display_name,
          organization_name: (invite.organizations as any)?.name || null,
        });
      }
      if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
        return errorResponse("Invitation has expired", 410);
      }
      return jsonResponse({
        email: invite.email,
        role: invite.role,
        display_name: invite.display_name,
        organization_name: (invite.organizations as any)?.name || null,
      });
    }

    if (invite.claimed_at) return errorResponse("Invitation already used", 410);
    if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
      return errorResponse("Invitation has expired", 410);
    }

    // Accept: requires authenticated caller whose email matches the invite
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return errorResponse("Sign in required to accept invitation", 401);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    // Retry getUser() up to 3 times with backoff — the GoTrue server may be
    // temporarily unreachable from the edge runtime (cold start, transient
    // network hiccup). A single failure should not block invite acceptance.
    let userData: { user: { id: string; email?: string; user_metadata?: Record<string, unknown> } } | null = null;
    let userErr: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      const result = await userClient.auth.getUser();
      if (!result.error && result.data?.user) {
        userData = result.data as typeof userData;
        userErr = null;
        break;
      }
      userErr = result.error;
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 200 * (attempt + 1)));
      }
    }
    if (userErr || !userData?.user) return errorResponse("Unauthorized", 401);

    const user = userData.user;
    const userEmail = (user.email || "").toLowerCase().trim();
    if (userEmail !== invite.email.toLowerCase().trim()) {
      return errorResponse("This invitation was sent to a different email address", 403);
    }

    // Ensure profile exists
    await admin.from("profiles").upsert(
      {
        id: user.id,
        email: userEmail,
        display_name:
          invite.display_name ||
          (user.user_metadata as any)?.display_name ||
          (user.user_metadata as any)?.full_name ||
          userEmail.split("@")[0],
      },
      { onConflict: "id" },
    );

    const { error: memErr } = await admin.from("organization_members").upsert(
      {
        organization_id: invite.organization_id,
        user_id: user.id,
        role: invite.role,
        display_name: invite.display_name,
      },
      { onConflict: "organization_id,user_id" },
    );
    if (memErr) {
      console.error("[accept-invite] member insert error", memErr);
      return errorResponse("Could not accept invitation", 500);
    }

    await admin
      .from("pending_invitations")
      .update({ claimed_at: new Date().toISOString() })
      .eq("id", invite.id);

    return jsonResponse({
      ok: true,
      organization_id: invite.organization_id,
      organization_name: (invite.organizations as any)?.name || null,
    });
  } catch (e) {
    console.error("[accept-invite] unexpected", e);
    return errorResponse("Internal server error", 500);
  }
});
