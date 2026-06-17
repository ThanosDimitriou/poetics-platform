/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

interface ClaimResult {
  claimed: number;
  healed: number;
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const authorization = request.headers.get('Authorization') ?? '';
    if (!authorization.startsWith('Bearer ')) {
      return json({ error: 'Unauthorized' }, 401);
    }

    const jwt = authorization.slice(7).trim();
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    );

    const { data: userData, error: userError } = await supabase.auth.getUser(jwt);
    if (userError || !userData.user) {
      return json({ error: 'Unauthorized' }, 401);
    }

    const user = userData.user;
    const email = user.email?.trim().toLowerCase();
    if (!email) {
      return json({ claimed: 0, healed: 0 } satisfies ClaimResult);
    }

    const displayName =
      user.user_metadata?.display_name ??
      user.user_metadata?.full_name ??
      user.email?.split('@')[0] ??
      null;

    // Ensure the profile exists even when the signup trigger hasn't created it yet.
    const { error: profileError } = await supabase.from('profiles').upsert({
      id: user.id,
      email: user.email,
      display_name: displayName,
    });

    if (profileError) {
      console.warn('claim-invitation profile upsert failed', profileError);
    }

    const { data: invitations, error: inviteError } = await supabase
      .from('pending_invitations')
      .select('id, organization_id, role, display_name, claimed_at')
      .ilike('email', email)
      .is('claimed_at', null);

    if (inviteError) {
      // Production may not have the invitation table yet. Treat that as a no-op
      // so auth flow never hard-fails on a missing parity migration.
      if (inviteError.code === 'PGRST205' || /pending_invitations/i.test(inviteError.message ?? '')) {
        return json({ claimed: 0, healed: 0 } satisfies ClaimResult);
      }

      throw inviteError;
    }

    let claimed = 0;
    for (const invite of invitations ?? []) {
      const { error: memberError } = await supabase
        .from('organization_members')
        .upsert({
          organization_id: invite.organization_id,
          user_id: user.id,
          role: invite.role,
          display_name: invite.display_name ?? displayName,
        });

      if (memberError) {
        throw memberError;
      }

      const { error: claimError } = await supabase
        .from('pending_invitations')
        .update({ claimed_at: new Date().toISOString() })
        .eq('id', invite.id);

      if (claimError) {
        throw claimError;
      }

      claimed += 1;
    }

    return json({ claimed, healed: 0 } satisfies ClaimResult);
  } catch (error) {
    console.error('claim-invitation error', error);
    return json({ error: 'Internal error' }, 500);
  }
});