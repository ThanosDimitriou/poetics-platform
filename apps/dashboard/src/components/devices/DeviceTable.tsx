import { Card } from '@/components/ui/card';
import type { PodDeviceSummary } from '@/hooks/usePodDevices';

function formatAge(timestamp: string | null) {
  if (!timestamp) {
    return 'n/a';
  }

  const ageSeconds = Math.max(0, Math.round((Date.now() - Date.parse(timestamp)) / 1000));
  if (ageSeconds < 60) {
    return `${ageSeconds}s ago`;
  }

  const ageMinutes = Math.round(ageSeconds / 60);
  return `${ageMinutes}m ago`;
}

export function DeviceTable({ devices, isLoading }: { devices: PodDeviceSummary[]; isLoading: boolean }) {
  if (isLoading) {
    return <Card>Loading device records...</Card>;
  }

  if (devices.length === 0) {
    return <Card>No paired devices found for the active organization.</Card>;
  }

  return (
    <Card className="overflow-hidden p-0">
      <table className="min-w-full divide-y divide-white/10 text-left text-sm">
        <thead className="bg-white/5 text-stone-300">
          <tr>
            <th className="px-4 py-3 font-medium">Device</th>
            <th className="px-4 py-3 font-medium">Model</th>
            <th className="px-4 py-3 font-medium">Pod</th>
            <th className="px-4 py-3 font-medium">Status</th>
            <th className="px-4 py-3 font-medium">Playback</th>
            <th className="px-4 py-3 font-medium">Battery</th>
            <th className="px-4 py-3 font-medium">Heartbeat</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {devices.map((device) => (
            <tr key={device.id} className="bg-black/10 text-stone-200">
              <td className="px-4 py-3 font-mono text-xs">{device.id}</td>
              <td className="px-4 py-3">{device.model}</td>
              <td className="px-4 py-3">{device.pod_id ?? 'Unassigned'}</td>
              <td className="px-4 py-3">{device.status}</td>
              <td className="px-4 py-3">
                <div>{device.playback_state}</div>
                <div className="text-xs text-stone-400">
                  {device.playback_position_seconds}s / {device.playback_duration_seconds}s
                </div>
              </td>
              <td className="px-4 py-3">
                {device.battery_percent ?? 'n/a'}
                {device.is_charging ? ' charging' : ''}
              </td>
              <td className="px-4 py-3">{formatAge(device.heartbeat_at ?? device.last_seen_at)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}