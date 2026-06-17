import type { DeviceCommand } from '@poetics/contracts';
import { broadcastDeviceCommand } from '@/hooks/usePodLiveChannel';
import { supabase } from '@/lib/supabase';

interface PodDeviceLookupRow {
  id: string;
  organization_id: string;
  paired_at: string | null;
}

interface InsertedCommandRow {
  id: string;
}

export async function enqueueDeviceCommandForPod(
  podId: string,
  command: DeviceCommand['command'],
  payload: DeviceCommand['payload'],
  requestedBy: string
) {
  const { data: device, error: deviceError } = await supabase
    .from('pod_devices')
    .select('id, organization_id, paired_at')
    .eq('pod_id', podId)
    .not('paired_at', 'is', null)
    .maybeSingle();

  if (deviceError) {
    throw deviceError;
  }

  if (!device) {
    return null;
  }

  const typedDevice = device as PodDeviceLookupRow;

  const queuedUntil = new Date(Date.now() + 45_000).toISOString();
  const { data: inserted, error: insertError } = await supabase
    .from('pod_device_commands')
    .insert({
      device_id: typedDevice.id,
      organization_id: typedDevice.organization_id,
      command,
      payload,
      requested_by: requestedBy,
      expires_at: queuedUntil,
      status: 'queued'
    })
    .select('id, device_id, command, payload, requested_at, expires_at, status')
    .single();

  if (insertError) {
    throw insertError;
  }

  const typedInserted = inserted as InsertedCommandRow;
  void broadcastDeviceCommand(typedDevice.id, typedInserted.id, command, payload);
  return inserted;
}