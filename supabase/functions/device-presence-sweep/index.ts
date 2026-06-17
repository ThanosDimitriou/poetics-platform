/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { corsHeaders } from '../_shared/cors.ts';

const OFFLINE_THRESHOLD_MS = 30_000;
const CLEAR_PLAYBACK_THRESHOLD_MS = 90_000;

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const authorization = request.headers.get('Authorization')?.replace('Bearer ', '') ?? '';

    if (!serviceRoleKey || authorization != serviceRoleKey) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, serviceRoleKey);
    const now = Date.now();
    const offlineBefore = new Date(now - OFFLINE_THRESHOLD_MS).toISOString();
    const clearPlaybackBefore = new Date(now - CLEAR_PLAYBACK_THRESHOLD_MS).toISOString();
    const nowIso = new Date(now).toISOString();

    const { data: offlineDevices } = await supabase
      .from('pod_devices')
      .update({ status: 'offline', updated_at: nowIso })
      .lt('last_seen_at', offlineBefore)
      .neq('status', 'offline')
      .select('id');

    const { data: resetTelemetry } = await supabase
      .from('pod_device_telemetry')
      .update({ playback_state: 'idle', playback_position_seconds: 0, playback_position_ms: null, updated_at: nowIso })
      .lt('heartbeat_at', clearPlaybackBefore)
      .neq('playback_state', 'idle')
      .select('device_id');

    const { data: expiredCommands } = await supabase
      .from('pod_device_commands')
      .update({ status: 'expired', error: 'Command TTL elapsed without acknowledgement' })
      .eq('status', 'queued')
      .lt('expires_at', nowIso)
      .select('id');

    return new Response(JSON.stringify({
      ok: true,
      marked_offline: offlineDevices?.length ?? 0,
      cleared_playback: resetTelemetry?.length ?? 0,
      expired_commands: expiredCommands?.length ?? 0,
      notes: 'Normal command TTL is expected around 45s. File transfer or file-push commands should use longer expires_at values.'
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('device-presence-sweep error', error);
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});