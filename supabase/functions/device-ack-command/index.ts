/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { authenticateDevice } from '../_shared/device-auth.ts';
import { corsHeaders } from '../_shared/cors.ts';

Deno.serve(async (request: Request) => {
  if (request.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const device = await authenticateDevice(request, supabase);

    if (!device) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const body = await request.json().catch(() => ({}));
    const commandId = String(body?.command_id ?? '').trim();
    const requestedStatus = String(body?.status ?? body?.result ?? '').trim();

    if (!commandId) {
      return new Response(JSON.stringify({ error: 'Missing command_id' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (requestedStatus !== 'ack' && requestedStatus !== 'failed') {
      return new Response(JSON.stringify({ error: 'status must be ack or failed' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const now = new Date().toISOString();
    const { data: existing } = await supabase
      .from('pod_device_commands')
      .select('id, status')
      .eq('id', commandId)
      .eq('device_id', device.id)
      .maybeSingle();

    if (!existing) {
      return new Response(JSON.stringify({ error: 'Command not found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    if (existing.status === 'ack' || existing.status === 'failed') {
      return new Response(JSON.stringify({ ok: true, idempotent: true }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' }
      });
    }

    const { error } = await supabase
      .from('pod_device_commands')
      .update({
        status: requestedStatus,
        acked_at: requestedStatus === 'ack' ? now : null,
        failed_at: requestedStatus === 'failed' ? now : null,
        error: requestedStatus === 'failed' ? String(body?.error ?? '').slice(0, 500) || null : null
      })
      .eq('id', commandId)
      .eq('device_id', device.id);

    if (error) {
      throw error;
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('device-ack-command error', error);
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});