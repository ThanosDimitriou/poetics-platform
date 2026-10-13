import { supabase } from '@/integrations/supabase/client';
import { broadcastDeviceCommand } from '@/hooks/usePodLiveChannel';

export type DeviceCommand = 'launch' | 'stop' | 'pause' | 'resume' | 'reboot' | 'set_volume';

export type DeviceCommandDelivery = { status: 'queued'; commandId: string } | { status: 'unpaired' };

export function requireOnlineDeviceControl(organizationId: string | null): asserts organizationId is string {
  if (!organizationId) throw new Error('Select an organization before controlling a headset.');
  if (!navigator.onLine) throw new Error('Headset controls are unavailable offline. Reconnect and try again.');
}

/**
 * Read the org-level intro videos (unskippable clips that play before every
 * experience) from app_settings. Stored as a JSON string array under the key
 * `intro_video_file_names`. Returns [] when none are configured, disabled,
 * or on any error — intros are strictly additive, so a failure here must never
 * block a launch.
 */
async function fetchIntroVideoFileNames(organizationId: string): Promise<string[]> {
  try {
    const [{ data: namesData }, { data: enabledData }] = await Promise.all([
      supabase
        .from('app_settings')
        .select('value')
        .eq('organization_id', organizationId)
        .eq('key', 'intro_video_file_names')
        .maybeSingle(),
      supabase
        .from('app_settings')
        .select('value')
        .eq('organization_id', organizationId)
        .eq('key', 'intro_videos_enabled')
        .maybeSingle(),
    ]);

    if (enabledData?.value !== 'true') return [];
    if (!namesData?.value) return [];

    const parsed = JSON.parse(namesData.value);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
      .map((v) => v.trim())
      .slice(0, 5);
  } catch {
    return [];
  }
}

/**
 * Enqueue a command durably before broadcasting. An unpaired pod is an explicit
 * outcome so manual pod bookkeeping cannot be mistaken for headset delivery.
 *
 * Delivery is dual-path:
 *  1. A durable INSERT into `pod_device_commands` (the authoritative queue an
 *     offline device drains on its next heartbeat).
 *  2. A best-effort broadcast over the live `pods:{org}` channel for instant
 *     delivery when the headset is online. The device dedupes by command id, so
 *     receiving both is harmless.
 *
 * For `launch` commands we also fold in the org-level `intro_video_file_names`
 * (unskippable clips the headset plays before the main video) unless the caller
 * already supplied the field. The field is omitted entirely when empty so the
 * payload stays backward-compatible.
 */
export async function enqueueDeviceCommandForPod(
  podId: string,
  command: DeviceCommand,
  payload: Record<string, unknown>,
  requestedBy: string,
  organizationId: string | null,
): Promise<DeviceCommandDelivery> {
  requireOnlineDeviceControl(organizationId);
  const { data: device, error: deviceError } = await supabase
    .from('pod_devices')
    .select('id, organization_id, paired_at')
    .eq('pod_id', podId)
    .eq('organization_id', organizationId)
    .is('retired_at', null)
    .not('paired_at', 'is', null)
    .maybeSingle();

  if (deviceError) throw new Error(`Could not find paired headset: ${deviceError.message}`);
  if (!device) return { status: 'unpaired' };
  if (device.organization_id !== organizationId) throw new Error('Headset does not belong to the active organization.');

  let finalPayload = payload;
  if (command === 'launch' && !('intro_video_file_names' in payload)) {
    const intros = await fetchIntroVideoFileNames(organizationId);
    if (intros.length > 0) {
      finalPayload = { ...payload, intro_video_file_names: intros };
    }
  }

  requireOnlineDeviceControl(organizationId);
  const { data: inserted, error: insertError } = await supabase
    .from('pod_device_commands')
    .insert([{
      device_id: device.id,
      organization_id: organizationId,
      command,
      payload: finalPayload as never,
      requested_by: requestedBy,
      // TTL must outlast the device's heartbeat poll interval so a stop/pause
      // issued mid-experience isn't expired before the headset next polls it.
      expires_at: new Date(Date.now() + 45_000).toISOString(),
    }])
    .select('id')
    .maybeSingle();

    window.dispatchEvent(new Event('poetics:command_queued'));
    // Fast path: push the same command id over the live channel for instant
  // delivery. The DB insert above stays authoritative if the broadcast misses.
  if (insertError) throw new Error(`Command was not queued: ${insertError.message}`);
  if (!inserted?.id) throw new Error('Command persistence could not be confirmed.');
  void broadcastDeviceCommand(device.id, inserted.id, command, finalPayload).catch((error) => {
    console.warn('[device-command] broadcast failed; durable command remains queued', error);
  });
  return { status: 'queued', commandId: inserted.id };
}
