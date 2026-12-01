/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';
import { sha256 } from '../_shared/device-auth.ts';

function randomHex(byteLength: number) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((value) => value.toString(16).padStart(2, '0')).join('');
}

async function issueDeviceSession(
  admin: ReturnType<typeof createClient>,
  deviceId: string,
  organizationId: string,
  existingAuthUserId: string | null
) {
  const email = `device-${deviceId}@devices.poetics.local`;
  const password = randomHex(32);
  const appMetadata = { organization_id: organizationId, device_id: deviceId, is_device: true };
  let authUserId = existingAuthUserId;

  if (authUserId) {
    const { error } = await admin.auth.admin.updateUserById(authUserId, {
      password,
      app_metadata: appMetadata
    });

    if (error) {
      authUserId = null;
    }
  }

  if (!authUserId) {
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      app_metadata: appMetadata
    });

    if (createError) {
      throw createError;
    }

    authUserId = created.user.id;
  }

  const authClient = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, {
    auth: {
      persistSession: false,
      autoRefreshToken: false
    }
  });

  const { data: sessionData, error: signInError } = await authClient.auth.signInWithPassword({
    email,
    password
  });

  if (signInError || !sessionData.session) {
    throw signInError ?? new Error('Failed to mint device session.');
  }

  return {
    authUserId,
    session: sessionData.session
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const pairCode = String(body?.pair_code ?? '').trim();
    const serial = body?.serial ? String(body.serial).slice(0, 200) : null;
    const firmwareVersion = body?.firmware_version ? String(body.firmware_version).slice(0, 100) : null;
    const model = body?.model ? String(body.model).slice(0, 80) : 'quest';

    if (!/^\d{6}$/.test(pairCode)) {
      return new Response(JSON.stringify({ error: 'Invalid pair code' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);

    const { data: device, error: lookupError } = await supabase
      .from('pod_devices')
      .select('id, organization_id, pod_id, paired_at, auth_user_id')
      .eq('pair_code', pairCode)
      .maybeSingle();

    if (lookupError) {
      throw lookupError;
    }

    if (!device) {
      return new Response(JSON.stringify({ error: 'Pair code not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (device.paired_at) {
      return new Response(JSON.stringify({ error: 'Pair code already used' }), {
        status: 409,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const deviceToken = randomHex(32);
    const deviceTokenHash = await sha256(deviceToken);

    let realtime: {
      access_token: string;
      refresh_token: string;
      expires_at: number | null;
      expires_in: number | null;
      topic: string;
    } | null = null;
    let authUserId: string | null = device.auth_user_id ?? null;

    try {
      const issued = await issueDeviceSession(
        supabase,
        device.id as string,
        device.organization_id as string,
        device.auth_user_id ?? null
      );
      authUserId = issued.authUserId;
      realtime = {
        access_token: issued.session.access_token,
        refresh_token: issued.session.refresh_token,
        expires_at: issued.session.expires_at ?? null,
        expires_in: issued.session.expires_in ?? null,
        topic: `pods:${device.organization_id}`
      };
    } catch (error) {
      console.error('pair-device: realtime session mint failed, falling back to heartbeat-only mode', error);
    }

    const now = new Date().toISOString();
    const { error: updateError } = await supabase
      .from('pod_devices')
      .update({
        device_token_hash: deviceTokenHash,
        pair_code: null,
        paired_at: now,
        serial,
        model,
        firmware_version: firmwareVersion,
        last_seen_at: now,
        status: 'online',
        auth_user_id: authUserId,
        realtime_topic: `pods:${device.organization_id}`,
        realtime_enabled: Boolean(authUserId)
      })
      .eq('id', device.id);

    if (updateError) {
      throw updateError;
    }

    await supabase.from('pod_device_telemetry').upsert({
      device_id: device.id,
      organization_id: device.organization_id,
      pod_id: device.pod_id,
      heartbeat_at: now,
      playback_state: 'idle'
    });

    return new Response(JSON.stringify({
      device_id: device.id,
      organization_id: device.organization_id,
      pod_id: device.pod_id ?? null,
      device_token: deviceToken,
      realtime
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('pair-device error', error);
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});