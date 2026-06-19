/// <reference path="../_shared/edge-runtime.d.ts" />
import { createClient } from 'npm:@supabase/supabase-js@2';
import { authenticateDevice } from '../_shared/device-auth.ts';
import { corsHeaders } from '../_shared/cors.ts';

async function resolveKiosk(supabase: ReturnType<typeof createClient>, podId: string | null, organizationId: string) {
  if (!podId) {
    return { enabled: false };
  }

  const { data: pod } = await supabase
    .from('pods')
    .select('id, kiosk_mode, selected_experience, subtitle_enabled, subtitle_language')
    .eq('id', podId)
    .maybeSingle();

  if (!pod?.kiosk_mode || !pod.selected_experience) {
    return { enabled: false };
  }

  const { data: introSetting } = await supabase
    .from('app_settings')
    .select('value')
    .eq('organization_id', organizationId)
    .eq('key', 'intro_video_file_names')
    .maybeSingle();

  let introVideoFileNames: string[] = [];
  try {
    const parsed = JSON.parse(introSetting?.value ?? '[]');
    introVideoFileNames = Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : [];
  } catch {
    introVideoFileNames = [];
  }

  // Resolve the experience by name to get its ID, video file name, and duration
  const { data: experience } = await supabase
    .from('experiences')
    .select('id, name, video_file_name, duration_seconds')
    .eq('organization_id', organizationId)
    .eq('name', pod.selected_experience)
    .maybeSingle();

  return {
    enabled: true,
    source: 'timeslot',
    experience_id: experience?.id ?? null,
    experience_name: experience?.name ?? pod.selected_experience,
    video_file_name: experience?.video_file_name ?? null,
    duration_seconds: experience?.duration_seconds ?? null,
    intro_video_file_names: introVideoFileNames,
    subtitles: {
      enabled: Boolean(pod.subtitle_enabled),
      language: pod.subtitle_language ?? null
    }
  };
}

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
    const now = new Date().toISOString();

    const telemetry = {
      device_id: device.id,
      organization_id: device.organization_id,
      pod_id: device.pod_id,
      battery_percent: body?.battery_percent ?? null,
      is_charging: body?.is_charging ?? null,
      temperature_celsius: body?.temperature_celsius ?? null,
      playback_state: body?.playback_state ?? 'idle',
      current_experience_id: body?.current_experience_id ?? null,
      playback_position_seconds: body?.playback_position_seconds ?? 0,
      playback_duration_seconds: body?.playback_duration_seconds ?? 0,
      playback_position_ms: body?.playback_position_ms ?? null,
      playback_duration_ms: body?.playback_duration_ms ?? null,
      subtitle_tracks: Array.isArray(body?.subtitle_tracks) ? body.subtitle_tracks : [],
      boot_id: body?.boot_id ?? null,
      telemetry_seq: body?.telemetry_seq ?? null,
      device_monotonic_ms: body?.device_monotonic_ms ?? null,
      heartbeat_at: now,
      received_at: now
    };

    await supabase.from('pod_device_telemetry').upsert(telemetry);

    await supabase
      .from('pod_devices')
      .update({
        last_seen_at: now,
        status: body?.is_charging ? 'charging' : 'online',
        playback_state: telemetry.playback_state,
        current_experience_id: telemetry.current_experience_id,
        playback_position_ms: telemetry.playback_position_ms,
        playback_duration_ms: telemetry.playback_duration_ms,
        playback_position_seconds: telemetry.playback_position_seconds,
        playback_duration_seconds: telemetry.playback_duration_seconds,
        battery_percent: telemetry.battery_percent,
        is_charging: telemetry.is_charging,
        temperature_celsius: telemetry.temperature_celsius,
        boot_id: telemetry.boot_id,
        telemetry_seq: telemetry.telemetry_seq,
        device_monotonic_ms: telemetry.device_monotonic_ms,
        realtime_topic: `pods:${device.organization_id}`,
        realtime_enabled: Boolean(device.auth_user_id),
        updated_at: now
      })
      .eq('id', device.id);

    const { data: pendingCommands } = await supabase
      .from('pod_device_commands')
      .select('id, device_id, command, payload, requested_at, expires_at, status, acked_at, error, received_at, started_at, failed_at')
      .eq('device_id', device.id)
      .eq('status', 'queued')
      .or(`expires_at.is.null,expires_at.gt.${now}`)
      .order('requested_at', { ascending: true })
      .limit(10);

    const kiosk = await resolveKiosk(supabase, device.pod_id, device.organization_id);

    return new Response(JSON.stringify({
      ok: true,
      pod_id: device.pod_id ?? null,
      pending_commands: pendingCommands ?? [],
      kiosk,
      realtime_topic: device.realtime_topic ?? `pods:${device.organization_id}`,
      realtime_enabled: Boolean(device.realtime_enabled || device.auth_user_id)
    }), {
      status: 200,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  } catch (error) {
    console.error('device-heartbeat error', error);
    return new Response(JSON.stringify({ error: 'Internal error' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });
  }
});