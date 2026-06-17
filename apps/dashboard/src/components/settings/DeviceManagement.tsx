import { useEffect, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import { Pod } from '@/types/pod';
import { Loader2, Plus, Trash2, Headphones, Copy, RotateCw } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

interface PodDevice {
  id: string;
  pod_id: string | null;
  serial: string | null;
  model: string;
  firmware_version: string | null;
  pair_code: string | null;
  paired_at: string | null;
  last_seen_at: string | null;
  status: string;
}

interface Telemetry {
  device_id: string;
  battery_percent: number | null;
  is_charging: boolean;
  playback_state: string;
  heartbeat_at: string;
}

interface PodOption { id: string; name: string }

interface DeviceManagementProps {
  organizationId: string;
}

function DevicePlaybackStatus({ podId, telemetry }: { podId: string | null; telemetry?: Telemetry }) {
  const fallbackPod: Pod = {
    id: podId ?? '',
    name: '',
    selected_experience: '',
    status: 'Inactive',
    notes: '',
    updated_at: '',
    updated_by: '',
    sort_order: 0,
    created_at: '',
    x_position: 50,
    y_position: 50,
    launch_state: 'idle',
    launch_requested_at: null,
    launched_at: null,
    launched_by: null,
    duration_minutes: null,
    eta_end_at: null,
    last_experience_change_at: null,
    last_experience_change_by: null,
    headset_serial: null,
    pod_code: null,
    in_service_since: null,
    health_status: null,
    kiosk_mode: false,
    staged_experience_id: null,
    subtitle_enabled: false,
    subtitle_language: null,
  };
  const playback = usePodPlayback(fallbackPod);
  const rawState = telemetry?.playback_state ?? 'idle';
  const displayState = playback?.isActive
    ? (playback.phase === 'launching' ? 'loading' : playback.phase)
    : rawState === 'playing'
    ? 'asleep'
    : rawState;

  if (!podId || displayState === 'idle') return null;

  return <span className="capitalize">{displayState}</span>;
}

function generatePairCode(): string {
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function isOnline(lastSeenAt: string | null): boolean {
  if (!lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() < 30_000;
}

export function DeviceManagement({ organizationId }: DeviceManagementProps) {
  const { toast } = useToast();
  const [loading, setLoading] = useState(true);
  const [devices, setDevices] = useState<PodDevice[]>([]);
  const [telemetry, setTelemetry] = useState<Record<string, Telemetry>>({});
  const [pods, setPods] = useState<PodOption[]>([]);
  const [now, setNow] = useState(Date.now());

  const [pairOpen, setPairOpen] = useState(false);
  const [pairModel, setPairModel] = useState<'quest_2' | 'quest_3'>('quest_3');
  const [pairPodId, setPairPodId] = useState<string>('__none__');
  const [pairCreatedCode, setPairCreatedCode] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [deleteId, setDeleteId] = useState<string | null>(null);

  const fetchAll = async () => {
    const [{ data: devs }, { data: tel }, { data: podRows }] = await Promise.all([
      supabase.from('pod_devices').select('id, pod_id, serial, model, firmware_version, pair_code, paired_at, last_seen_at, status').eq('organization_id', organizationId).order('created_at', { ascending: false }),
      supabase.from('pod_device_telemetry').select('*').eq('organization_id', organizationId),
      supabase.from('pods').select('id, name').eq('organization_id', organizationId).order('sort_order'),
    ]);
    setDevices((devs ?? []) as PodDevice[]);
    setTelemetry(Object.fromEntries(((tel ?? []) as Telemetry[]).map(t => [t.device_id, t])));
    setPods((podRows ?? []) as PodOption[]);
    setLoading(false);
  };

  useEffect(() => {
    fetchAll();
    const channel = supabase.channel(`devices-${organizationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pod_devices', filter: `organization_id=eq.${organizationId}` }, fetchAll)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pod_device_telemetry', filter: `organization_id=eq.${organizationId}` }, fetchAll)
      .subscribe();
    const tick = setInterval(() => setNow(Date.now()), 5000);
    return () => { supabase.removeChannel(channel); clearInterval(tick); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [organizationId]);

  const handleCreatePair = async () => {
    setCreating(true);
    try {
      // Ensure a unique 6-digit code (retry up to 3 times)
      let code = generatePairCode();
      for (let i = 0; i < 3; i++) {
        const { data: existing } = await supabase.from('pod_devices').select('id').eq('pair_code', code).maybeSingle();
        if (!existing) break;
        code = generatePairCode();
      }
      const { error } = await supabase.from('pod_devices').insert({
        organization_id: organizationId,
        pod_id: pairPodId === '__none__' ? null : pairPodId,
        model: pairModel,
        pair_code: code,
        status: 'unknown',
      });
      if (error) throw error;
      setPairCreatedCode(code);
    } catch (err: unknown) {
      console.error(err);
      toast({ title: 'Error', description: 'Could not generate pair code', variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const handleRegenerateCode = async (deviceId: string) => {
    const code = generatePairCode();
    const { error } = await supabase.from('pod_devices').update({
      pair_code: code, paired_at: null, device_token_hash: null, status: 'unknown',
    }).eq('id', deviceId);
    if (error) {
      toast({ title: 'Error', description: 'Could not regenerate code', variant: 'destructive' });
    } else {
      toast({ title: 'New code', description: `Pair code: ${code}` });
    }
  };

  const handleAssignPod = async (deviceId: string, podId: string) => {
    const { error } = await supabase.from('pod_devices').update({
      pod_id: podId === '__none__' ? null : podId,
    }).eq('id', deviceId);
    if (error) toast({ title: 'Error', description: 'Could not assign pod', variant: 'destructive' });
  };

  const handleDelete = async () => {
    if (!deleteId) return;
    const { error } = await supabase.from('pod_devices').delete().eq('id', deleteId);
    if (error) {
      toast({ title: 'Error', description: 'Could not delete device', variant: 'destructive' });
    } else {
      toast({ title: 'Device removed' });
    }
    setDeleteId(null);
  };

  const closePairDialog = () => {
    setPairOpen(false);
    setPairCreatedCode(null);
    setPairModel('quest_3');
    setPairPodId('__none__');
  };

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-medium">Headsets</h2>
          <p className="text-sm text-muted-foreground mt-1">
            Pair Quest devices to monitor battery, status, and remotely launch experiences.
          </p>
        </div>
        <Button onClick={() => setPairOpen(true)} size="sm">
          <Plus className="w-4 h-4 mr-2" />
          Pair headset
        </Button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="w-4 h-4 animate-spin" /> Loading devices...
        </div>
      ) : devices.length === 0 ? (
        <div className="border border-border rounded-xl p-8 text-center text-sm text-muted-foreground">
          <Headphones className="w-8 h-8 mx-auto mb-3 opacity-50" />
          No headsets paired yet.
        </div>
      ) : (
        <div className="space-y-2">
          {devices.map(device => {
            const tel = telemetry[device.id];
            const online = isOnline(device.last_seen_at);
            const pod = pods.find(p => p.id === device.pod_id);
            void now; // re-render on tick
            return (
              <div key={device.id} className="border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex-1 min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`w-2 h-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                    <span className="font-medium text-sm">
                      {device.serial || `${device.model === 'quest_3' ? 'Quest 3' : 'Quest 2'} device`}
                    </span>
                    <Badge variant="outline" className="text-xs">
                      {device.model === 'quest_3' ? 'Quest 3' : 'Quest 2'}
                    </Badge>
                    {device.paired_at ? (
                      <Badge variant="outline" className="text-xs">
                        {online ? 'Online' : 'Offline'}
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="text-xs">Awaiting pair</Badge>
                    )}
                  </div>
                  <div className="text-xs text-muted-foreground flex items-center gap-3 flex-wrap">
                    {tel?.battery_percent != null && (
                      <span>{tel.battery_percent}%{tel.is_charging ? ' ⚡' : ''}</span>
                    )}
                    <DevicePlaybackStatus podId={device.pod_id} telemetry={tel} />
                    {device.last_seen_at && (
                      <span>Last seen {formatDistanceToNow(new Date(device.last_seen_at), { addSuffix: true })}</span>
                    )}
                    {device.firmware_version && <span>v{device.firmware_version}</span>}
                  </div>
                  {device.pair_code && !device.paired_at && (
                    <div className="text-xs text-muted-foreground">
                      Pair code: <span className="font-mono font-medium text-foreground">{device.pair_code}</span>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <Select value={device.pod_id ?? '__none__'} onValueChange={(v) => handleAssignPod(device.id, v)}>
                    <SelectTrigger className="w-40 h-9 text-sm">
                      <SelectValue placeholder="Assign to pod" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Unassigned</SelectItem>
                      {pods.map(p => (
                        <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!device.paired_at && (
                    <Button variant="ghost" size="icon" onClick={() => handleRegenerateCode(device.id)} title="New code">
                      <RotateCw className="w-4 h-4" />
                    </Button>
                  )}
                  <Button variant="ghost" size="icon" onClick={() => setDeleteId(device.id)} title="Remove">
                    <Trash2 className="w-4 h-4 text-destructive" />
                  </Button>
                </div>
                {pod && <span className="hidden" aria-hidden>{pod.name}</span>}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={pairOpen} onOpenChange={(o) => (o ? setPairOpen(true) : closePairDialog())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pair a headset</DialogTitle>
            <DialogDescription>
              Generate a 6-digit code, then enter it in the Poetics companion app on the Quest.
            </DialogDescription>
          </DialogHeader>

          {pairCreatedCode ? (
            <div className="space-y-4 py-4">
              <div className="text-center">
                <div className="font-mono text-4xl tracking-[0.4em] font-medium">{pairCreatedCode}</div>
                <p className="text-xs text-muted-foreground mt-3">
                  Enter this code in the headset. The device will appear here once connected.
                </p>
              </div>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => {
                  navigator.clipboard.writeText(pairCreatedCode);
                  toast({ title: 'Code copied' });
                }}
              >
                <Copy className="w-4 h-4 mr-2" />
                Copy code
              </Button>
            </div>
          ) : (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label>Headset model</Label>
                <Select value={pairModel} onValueChange={(v) => setPairModel(v as 'quest_2' | 'quest_3')}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="quest_3">Quest 3</SelectItem>
                    <SelectItem value="quest_2">Quest 2</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label>Assign to pod (optional)</Label>
                <Select value={pairPodId} onValueChange={setPairPodId}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__none__">Unassigned (spare)</SelectItem>
                    {pods.map(p => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <DialogFooter>
            {pairCreatedCode ? (
              <Button onClick={closePairDialog}>Done</Button>
            ) : (
              <>
                <Button variant="ghost" onClick={closePairDialog}>Cancel</Button>
                <Button onClick={handleCreatePair} disabled={creating}>
                  {creating && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                  Generate code
                </Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteId} onOpenChange={(o) => !o && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this headset?</AlertDialogTitle>
            <AlertDialogDescription>
              The device's token will be revoked immediately. It can be paired again with a new code.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
