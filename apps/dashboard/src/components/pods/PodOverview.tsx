import { useMemo, useState } from 'react';
import { ClipboardPlus, Pause, Plus, RadioTower, RotateCcw, Square, Trash2, Waves } from 'lucide-react';
import { Card } from '@/components/ui/card';
import { useOrganizationId } from '@/app/organization-context';
import { usePodDevices } from '@/hooks/usePodDevices';
import { usePodLiveChannel } from '@/hooks/usePodLiveChannel';
import { usePods } from '@/hooks/usePods';
import { enqueueDeviceCommandForPod } from '@/lib/deviceCommands';
import { createOrRefreshPairingForPod, unassignDeviceFromPod } from '@/lib/podDeviceManagement';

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

export function PodOverview() {
  const { canManageCommands, canManagePods, operatorMode, organizationId, userEmail } = useOrganizationId();
  const live = usePodLiveChannel(organizationId);
  const { devices, isLoading: devicesLoading } = usePodDevices(organizationId, live.telemetry);
  const { addPod, deletePod, pods, isLoading: podsLoading, refetch } = usePods(organizationId);
  const [pendingAction, setPendingAction] = useState<string | null>(null);
  const [newPodName, setNewPodName] = useState('');
  const [podMutationError, setPodMutationError] = useState<string | null>(null);

  const devicesByPodId = useMemo(() => {
    return new Map(devices.filter((device) => device.pod_id).map((device) => [device.pod_id as string, device]));
  }, [devices]);

  async function sendCommand(podId: string, command: string) {
    setPendingAction(`${podId}:${command}`);
    try {
      await enqueueDeviceCommandForPod(podId, command, {}, userEmail ?? 'dashboard');
    } finally {
      setPendingAction(null);
    }
  }

  async function handleAddPod() {
    setPodMutationError(null);
    setPendingAction('add-pod');
    try {
      await addPod(newPodName);
      setNewPodName('');
    } catch (error) {
      setPodMutationError(error instanceof Error ? error.message : 'Unable to add pod.');
    } finally {
      setPendingAction(null);
    }
  }

  async function handlePairing(podId: string) {
    setPodMutationError(null);
    setPendingAction(`${podId}:pair`);
    try {
      await createOrRefreshPairingForPod(organizationId, podId);
      refetch();
    } catch (error) {
      setPodMutationError(error instanceof Error ? error.message : 'Unable to create pair code.');
    } finally {
      setPendingAction(null);
    }
  }

  async function handleUnassignDevice(deviceId: string) {
    setPodMutationError(null);
    setPendingAction(`${deviceId}:unassign`);
    try {
      await unassignDeviceFromPod(deviceId);
      refetch();
    } catch (error) {
      setPodMutationError(error instanceof Error ? error.message : 'Unable to unassign device.');
    } finally {
      setPendingAction(null);
    }
  }

  async function handleDeletePod(podId: string) {
    setPodMutationError(null);
    setPendingAction(`${podId}:delete`);
    try {
      await deletePod(podId);
    } catch (error) {
      setPodMutationError(error instanceof Error ? error.message : 'Unable to delete pod.');
    } finally {
      setPendingAction(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-xs uppercase tracking-[0.3em] text-tide-300">Pod fast path</p>
              <h2 className="mt-2 text-xl font-semibold">Realtime channel</h2>
            </div>
            <span className="rounded-full border border-white/10 px-3 py-1 text-xs text-stone-200">
              {live.status}
            </span>
          </div>
          <div className="mt-6 grid gap-3 sm:grid-cols-4">
            <div className="rounded-2xl bg-white/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Organization</p>
              <p className="mt-2 break-all text-sm text-stone-100">{organizationId || 'Unset'}</p>
            </div>
            <div className="rounded-2xl bg-white/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Pods</p>
              <p className="mt-2 text-2xl font-semibold text-stone-50">{pods.length}</p>
            </div>
            <div className="rounded-2xl bg-white/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Presence</p>
              <p className="mt-2 text-2xl font-semibold text-stone-50">{live.presence.size}</p>
            </div>
            <div className="rounded-2xl bg-white/5 p-4">
              <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Telemetry</p>
              <p className="mt-2 text-2xl font-semibold text-stone-50">{live.telemetry.size}</p>
            </div>
          </div>
        </Card>
        <Card>
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-amber-400/15 p-3 text-amber-200">
              <Waves className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-medium">Authoritative fallback</h3>
              <p className="mt-2 text-sm text-stone-300">
                DB heartbeat remains the source of truth. Live presence and telemetry accelerate state transitions,
                but pod control must still work when Realtime drops.
              </p>
            </div>
          </div>
          <div className="mt-5 flex items-center gap-2 text-sm text-stone-300">
            <RadioTower className="h-4 w-4 text-tide-300" />
            {devices.length} paired device records loaded
          </div>
          <div className="mt-4 text-sm text-stone-400">Operator mode: {operatorMode ?? 'unresolved'}</div>
        </Card>
      </div>

      {canManagePods ? (
        <Card>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex-1 text-sm text-stone-200">
              New pod name
              <input
                value={newPodName}
                onChange={(event) => setNewPodName(event.target.value)}
                className="mt-2 w-full rounded-2xl border border-white/10 bg-black/30 px-4 py-3 text-stone-50 outline-none"
                placeholder="Pod A"
              />
            </label>
            <button
              type="button"
              disabled={pendingAction === 'add-pod' || newPodName.trim().length === 0}
              onClick={() => void handleAddPod()}
              className="inline-flex items-center gap-2 rounded-full bg-amber-400 px-5 py-3 text-sm font-medium text-stone-950 disabled:opacity-40"
            >
              <Plus className="h-4 w-4" /> Add pod
            </button>
          </div>
          {podMutationError ? <p className="mt-3 text-sm text-rose-300">{podMutationError}</p> : null}
        </Card>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        {podsLoading || devicesLoading ? <Card>Loading pods and device state...</Card> : null}
        {!podsLoading && pods.length === 0 ? <Card>No pods found for the active organization.</Card> : null}
        {pods.map((pod) => {
          const device = devicesByPodId.get(pod.id) ?? null;
          const isPresent = device ? live.presence.has(device.id) : false;
          const heartbeatAge = formatAge(device?.heartbeat_at ?? device?.last_seen_at ?? null);
          const actionBase = `${pod.id}:`;

          return (
            <Card key={pod.id}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-xs uppercase tracking-[0.3em] text-stone-400">Pod</p>
                  <h3 className="mt-2 text-xl font-semibold text-stone-50">{pod.name}</h3>
                  <p className="mt-2 text-sm text-stone-300">
                    Launch state: <span className="capitalize text-stone-100">{pod.launch_state}</span>
                  </p>
                </div>
                <span
                  className={[
                    'rounded-full border px-3 py-1 text-xs',
                    isPresent ? 'border-emerald-400/50 text-emerald-200' : 'border-white/10 text-stone-300'
                  ].join(' ')}
                >
                  {isPresent ? 'live present' : 'db fallback'}
                </span>
              </div>

              <div className="mt-5 grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl bg-white/5 p-4 text-sm text-stone-200">
                  <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Experience</p>
                  <p className="mt-2">{pod.selected_experience || 'No selected experience'}</p>
                </div>
                <div className="rounded-2xl bg-white/5 p-4 text-sm text-stone-200">
                  <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Device</p>
                  <p className="mt-2">{device ? `${device.model} · ${device.status}` : 'No paired device'}</p>
                </div>
                <div className="rounded-2xl bg-white/5 p-4 text-sm text-stone-200">
                  <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Playback</p>
                  <p className="mt-2 capitalize">{device?.playback_state ?? 'idle'}</p>
                  <p className="mt-1 text-xs text-stone-400">
                    {device ? `${device.playback_position_seconds}s / ${device.playback_duration_seconds}s` : 'No telemetry yet'}
                  </p>
                </div>
                <div className="rounded-2xl bg-white/5 p-4 text-sm text-stone-200">
                  <p className="text-xs uppercase tracking-[0.2em] text-stone-400">Heartbeat</p>
                  <p className="mt-2">{heartbeatAge}</p>
                  <p className="mt-1 text-xs text-stone-400">
                    Battery{' '}
                    {device?.battery_percent == null
                      ? 'n/a'
                      : `${device.battery_percent}%${device.is_charging ? ' charging' : ''}`}
                  </p>
                </div>
              </div>

              <div className="mt-5 flex flex-wrap gap-2">
                {canManageCommands ? (
                  <>
                    <button
                      type="button"
                      disabled={!device || pendingAction === `${actionBase}pause`}
                      onClick={() => void sendCommand(pod.id, 'pause')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-stone-100 disabled:opacity-40"
                    >
                      <Pause className="h-4 w-4" /> Pause
                    </button>
                    <button
                      type="button"
                      disabled={!device || pendingAction === `${actionBase}stop`}
                      onClick={() => void sendCommand(pod.id, 'stop')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-stone-100 disabled:opacity-40"
                    >
                      <Square className="h-4 w-4" /> Stop
                    </button>
                    <button
                      type="button"
                      disabled={!device || pendingAction === `${actionBase}reboot`}
                      onClick={() => void sendCommand(pod.id, 'reboot')}
                      className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-stone-100 disabled:opacity-40"
                    >
                      <RotateCcw className="h-4 w-4" /> Reboot
                    </button>
                  </>
                ) : null}
                {canManagePods ? (
                  <>
                    <button
                      type="button"
                      disabled={pendingAction === `${actionBase}pair`}
                      onClick={() => void handlePairing(pod.id)}
                      className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-stone-100 disabled:opacity-40"
                    >
                      <ClipboardPlus className="h-4 w-4" /> {device?.paired_at ? 'Regenerate pair code' : 'Create pair code'}
                    </button>
                    {device ? (
                      <button
                        type="button"
                        disabled={pendingAction === `${device.id}:unassign`}
                        onClick={() => void handleUnassignDevice(device.id)}
                        className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-sm text-stone-100 disabled:opacity-40"
                      >
                        <RadioTower className="h-4 w-4" /> Unassign device
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={pendingAction === `${actionBase}delete`}
                      onClick={() => void handleDeletePod(pod.id)}
                      className="inline-flex items-center gap-2 rounded-full border border-rose-400/20 bg-rose-400/10 px-4 py-2 text-sm text-rose-100 disabled:opacity-40"
                    >
                      <Trash2 className="h-4 w-4" /> Delete pod
                    </button>
                  </>
                ) : null}
              </div>
              {device?.pair_code ? <p className="mt-3 font-mono text-xs text-amber-200">Pair code: {device.pair_code}</p> : null}
            </Card>
          );
        })}
      </div>
    </div>
  );
}