import { useQuery } from '@tanstack/react-query';
import type { TelemetryPayload } from '@poetics/contracts';
import { supabase } from '@/lib/supabase';

interface PodDeviceRow {
  id: string;
  organization_id: string;
  pod_id: string | null;
  pair_code: string | null;
  model: string;
  last_seen_at: string | null;
  paired_at: string | null;
  status: string;
}

interface PodTelemetryRow {
  device_id: string;
  playback_state: string;
  battery_percent: number | null;
  is_charging: boolean | null;
  temperature_celsius: number | null;
  current_experience_id: string | null;
  playback_position_seconds: number;
  playback_duration_seconds: number;
  heartbeat_at: string | null;
}

export interface PodDeviceSummary {
  id: string;
  organization_id: string;
  pod_id: string | null;
  pair_code: string | null;
  model: string;
  paired_at: string | null;
  last_seen_at: string | null;
  status: string;
  playback_state: string;
  battery_percent: number | null;
  is_charging: boolean | null;
  temperature_celsius: number | null;
  current_experience_id: string | null;
  playback_position_seconds: number;
  playback_duration_seconds: number;
  heartbeat_at: string | null;
}

async function fetchDevices(organizationId: string): Promise<PodDeviceSummary[]> {
  const [{ data: devices, error: deviceError }, { data: telemetry, error: telemetryError }] = await Promise.all([
    supabase
      .from('pod_devices')
      .select('id, organization_id, pod_id, pair_code, model, last_seen_at, paired_at, status')
      .eq('organization_id', organizationId),
    supabase
      .from('pod_device_telemetry')
      .select(
        'device_id, playback_state, battery_percent, is_charging, temperature_celsius, current_experience_id, playback_position_seconds, playback_duration_seconds, heartbeat_at'
      )
      .eq('organization_id', organizationId)
  ]);

  if (deviceError) {
    throw deviceError;
  }

  if (telemetryError) {
    throw telemetryError;
  }

  const typedDevices = (devices ?? []) as PodDeviceRow[];
  const typedTelemetry = (telemetry ?? []) as PodTelemetryRow[];
  const telemetryByDevice = new Map(typedTelemetry.map((row) => [row.device_id, row]));

  return typedDevices.map((device) => ({
    ...device,
    playback_state: telemetryByDevice.get(device.id)?.playback_state ?? 'idle',
    battery_percent: telemetryByDevice.get(device.id)?.battery_percent ?? null,
    is_charging: telemetryByDevice.get(device.id)?.is_charging ?? null,
    temperature_celsius: telemetryByDevice.get(device.id)?.temperature_celsius ?? null,
    current_experience_id: telemetryByDevice.get(device.id)?.current_experience_id ?? null,
    playback_position_seconds: telemetryByDevice.get(device.id)?.playback_position_seconds ?? 0,
    playback_duration_seconds: telemetryByDevice.get(device.id)?.playback_duration_seconds ?? 0,
    heartbeat_at: telemetryByDevice.get(device.id)?.heartbeat_at ?? null
  }));
}

export function usePodDevices(
  organizationId: string,
  liveTelemetry: Map<string, TelemetryPayload>
): { devices: PodDeviceSummary[]; isLoading: boolean } {
  const query = useQuery({
    queryKey: ['pod-devices', organizationId],
    queryFn: () => fetchDevices(organizationId),
    enabled: organizationId.length > 0,
    staleTime: 5_000,
    refetchInterval: 5_000
  });

  const devices = (query.data ?? []).map((device) => {
    const live = liveTelemetry.get(device.id);
    return {
      ...device,
      playback_state: live?.playback_state ?? device.playback_state,
      battery_percent: live?.battery_percent ?? device.battery_percent,
      is_charging: live?.is_charging ?? device.is_charging,
      temperature_celsius: live?.temperature_celsius ?? device.temperature_celsius,
      current_experience_id: live?.current_experience_id ?? device.current_experience_id,
      playback_position_seconds: live?.playback_position_seconds ?? device.playback_position_seconds,
      playback_duration_seconds: live?.playback_duration_seconds ?? device.playback_duration_seconds,
      heartbeat_at: live?.heartbeat_at ?? device.heartbeat_at
    };
  });

  return {
    devices,
    isLoading: query.isLoading
  };
}