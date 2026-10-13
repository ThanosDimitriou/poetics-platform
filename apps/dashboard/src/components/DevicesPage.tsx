import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '@/integrations/supabase/client';
import { useOrganizationId } from '@/hooks/useOrganization';
import { usePods } from '@/hooks/usePods';
import { useToast } from '@/hooks/use-toast';
import { issueDevicePairCode } from '@/lib/devicePairing';
import { Pod } from '@/types/pod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Calendar } from '@/components/ui/calendar';
import {
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { cn } from '@/lib/utils';
import { PodHealthStatus } from '@/types/pod';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import {
  Plus, MonitorSmartphone, Boxes, Plug, MoreHorizontal, Pencil, Trash2, Copy, RotateCw, Link2Off, Loader2,
  Hash, Tag, CalendarIcon, HeartPulse, SlidersHorizontal,
} from 'lucide-react';
import { formatDistanceToNow, format } from 'date-fns';

interface PodDevice {
  id: string;
  pod_id: string | null;
  serial: string | null;
  model: string;
  firmware_version: string | null;
  pair_code: string | null;
  pair_code_expires_at: string | null;
  pairing_pod_id: string | null;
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

function DevicePlaybackStatus({ pod, telemetry }: { pod: Pod; telemetry?: Telemetry }) {
  const playback = usePodPlayback(pod);
  const rawState = telemetry?.playback_state ?? 'idle';
  const displayState = playback?.isActive
    ? (playback.phase === 'launching' ? 'loading' : playback.phase)
    : rawState === 'playing'
    ? 'asleep'
    : rawState;

  if (displayState === 'idle') return null;

  return <span className="capitalize">· {displayState}</span>;
}

function isOnline(lastSeenAt: string | null): boolean {
  if (!lastSeenAt) return false;
  return Date.now() - new Date(lastSeenAt).getTime() < 30_000;
}

const HEALTH_OPTIONS: { value: PodHealthStatus; label: string }[] = [
  { value: 'excellent', label: 'Excellent' },
  { value: 'good', label: 'Good' },
  { value: 'bad', label: 'Bad' },
];

const HEALTH_STYLES: Record<PodHealthStatus, string> = {
  excellent: 'border-emerald-500/40 text-emerald-500',
  good: 'border-amber-500/40 text-amber-500',
  bad: 'border-destructive/50 text-destructive',
};

export function DevicesPage() {
  const organizationId = useOrganizationId();
  const { toast } = useToast();
  const { pods, addPod, getNextPodCode, updatePod, deletePod } = usePods();

  const [devices, setDevices] = useState<PodDevice[]>([]);
  const [telemetry, setTelemetry] = useState<Record<string, Telemetry>>({});
  const [devicesLoading, setDevicesLoading] = useState(true);
  const [, setNow] = useState(Date.now());

  // Rename pod (inline)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const renamePending = useRef(false);

  // Delete pod
  const [deletePodId, setDeletePodId] = useState<string | null>(null);

  // Pair flow
  const [pairPod, setPairPod] = useState<Pod | null>(null);
  const [pairModel, setPairModel] = useState<'quest_2' | 'quest_3'>('quest_3');
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [pairExpiresAt, setPairExpiresAt] = useState<string | null>(null);
  const [creatingPair, setCreatingPair] = useState(false);

  // Create / edit details dialog
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsMode, setDetailsMode] = useState<'create' | 'edit'>('edit');
  const [detailsPodId, setDetailsPodId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formSerial, setFormSerial] = useState('');
  const [formInService, setFormInService] = useState<Date | undefined>(undefined);
  const [formHealth, setFormHealth] = useState<PodHealthStatus | '__none__'>('__none__');
  const [savingDetails, setSavingDetails] = useState(false);



  useEffect(() => {
    if (!organizationId) return;
    const fetchDevices = async () => {
      const [{ data: devs }, { data: tel }] = await Promise.all([
        supabase.from('pod_devices').select('id, pod_id, pairing_pod_id, serial, model, firmware_version, pair_code, pair_code_expires_at, paired_at, last_seen_at, status').is('retired_at', null).eq('organization_id', organizationId),
        supabase.from('pod_device_telemetry').select('*').eq('organization_id', organizationId),
      ]);
      setDevices((devs ?? []) as PodDevice[]);
      setTelemetry(Object.fromEntries(((tel ?? []) as Telemetry[]).map(t => [t.device_id, t])));
      setDevicesLoading(false);
    };
    fetchDevices();
    const channel = supabase.channel(`devices-page-${organizationId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pod_devices', filter: `organization_id=eq.${organizationId}` }, fetchDevices)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'pod_device_telemetry', filter: `organization_id=eq.${organizationId}` }, fetchDevices)
      .subscribe();
    const tick = setInterval(() => setNow(Date.now()), 5000);
    return () => { supabase.removeChannel(channel); clearInterval(tick); };
  }, [organizationId]);

  const deviceByPod = useMemo(() => {
    const map: Record<string, PodDevice> = {};
    for (const d of devices) {
      const target = d.pod_id ?? d.pairing_pod_id;
      if (target && (!map[target] || d.paired_at)) map[target] = d;
    }
    return map;
  }, [devices]);

  const openCreateDialog = () => {
    setDetailsMode('create');
    setDetailsPodId(null);
    setFormName('');
    setFormCode(getNextPodCode());
    setFormSerial('');
    setFormInService(new Date());
    setFormHealth('__none__');
    setDetailsOpen(true);
  };

  const handleStartRename = (pod: Pod) => {
    setEditingId(pod.id);
    setEditingName(pod.name);
  };
  const handleSaveRename = async () => {
    if (!editingId || renamePending.current) return;
    const name = editingName.trim().slice(0, 100);
    renamePending.current = true;
    try {
      if (name) await updatePod(editingId, { name });
      setEditingId(null);
      setEditingName('');
    } catch (error) {
      toast({ title: 'Pod name could not be saved', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally {
      renamePending.current = false;
    }
  };

  const openDetailsDialog = (pod: Pod) => {
    setDetailsMode('edit');
    setDetailsPodId(pod.id);
    setFormName(pod.name);
    setFormCode(pod.pod_code ?? '');
    setFormSerial(pod.headset_serial ?? '');
    setFormInService(pod.in_service_since ? new Date(pod.in_service_since) : undefined);
    setFormHealth(pod.health_status ?? '__none__');
    setDetailsOpen(true);
  };

  const handleSaveDetails = async () => {
    const name = formName.trim().slice(0, 100);
    if (!name) {
      toast({ title: 'Pod name required', variant: 'destructive' });
      return;
    }
    setSavingDetails(true);
    try {
      const details = {
        pod_code: formCode.trim().slice(0, 50) || null,
        headset_serial: formSerial.trim().slice(0, 100) || null,
        in_service_since: formInService ? format(formInService, 'yyyy-MM-dd') : null,
        health_status: formHealth === '__none__' ? null : formHealth,
      };
      if (detailsMode === 'create') {
        await addPod(name, details);
      } else if (detailsPodId) {
        await updatePod(detailsPodId, { name, ...details });
      }
      setDetailsOpen(false);
    } catch (error) {
      toast({ title: 'Pod details could not be saved', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally {
      setSavingDetails(false);
    }
  };

  const openPairDialog = (pod: Pod) => {
    setPairPod(pod);
    setPairCode(null);
    setPairExpiresAt(null);
    setPairModel('quest_3');
  };

  const handleCreatePair = async () => {
    if (!pairPod || !organizationId) return;
    setCreatingPair(true);
    try {
      const issued = await issueDevicePairCode(organizationId, pairPod.id, pairModel);
      setPairCode(issued.code);
      setPairExpiresAt(issued.expiresAt);
    } catch (err) {
      console.error(err);
      toast({ title: 'Error', description: err instanceof Error ? err.message : 'Could not generate pair code', variant: 'destructive' });
    } finally {
      setCreatingPair(false);
    }
  };

  const handleRegenerateCode = async (deviceId: string) => {
    try {
      const device = devices.find(d => d.id === deviceId);
      const issued = await issueDevicePairCode(organizationId, device?.pairing_pod_id ?? device?.pod_id ?? null, device?.model ?? 'quest_3', deviceId);
      toast({ title: 'New pair code', description: `${issued.code} · expires ${new Date(issued.expiresAt).toLocaleTimeString()}` });
    } catch (error) {
      toast({ title: 'Error', description: error instanceof Error ? error.message : 'Could not regenerate code', variant: 'destructive' });
    }
  };

  const handleUnpair = async (deviceId: string) => {
    const { error } = await supabase.from('pod_devices').delete().eq('id', deviceId);
    if (error) {
      toast({ title: 'Error', description: 'Could not unpair device', variant: 'destructive' });
    } else {
      toast({ title: 'Device unpaired' });
    }
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({ title: 'Copied', description: text });
  };

  const podToDelete = pods.find(p => p.id === deletePodId);

  return (
    <div className="space-y-4 md:space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-medium tracking-tight">Pods</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Manage pods and pair Quest headsets. One headset per pod.
          </p>
        </div>
        <Button onClick={openCreateDialog} size="sm">
          <Plus className="w-4 h-4 mr-2" /> Add pod
        </Button>
      </div>

      {/* Pods list */}
      {pods.length === 0 ? (
        <div className="border border-border rounded-xl p-8 text-center text-sm text-muted-foreground">
          <Boxes className="w-8 h-8 mx-auto mb-3 opacity-50" />
          No pods yet. Add your first pod above.
        </div>
      ) : (
        <div className="space-y-2">
          {pods.map(pod => {
            const device = deviceByPod[pod.id];
            const tel = device ? telemetry[device.id] : undefined;
            const online = device ? isOnline(device.last_seen_at) : false;
            const isEditing = editingId === pod.id;

            return (
              <div key={pod.id} className="border border-border rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-4">
                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    {isEditing ? (
                      <Input
                        value={editingName}
                        onChange={(e) => setEditingName(e.target.value)}
                        maxLength={100}
                        autoFocus
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleSaveRename();
                          if (e.key === 'Escape') { setEditingId(null); setEditingName(''); }
                        }}
                        onBlur={handleSaveRename}
                        className="h-8 w-48"
                      />
                    ) : (
                      <span className="font-medium text-foreground">{pod.name}</span>
                    )}
                  </div>

                  {/* Device row */}
                  {device ? (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground flex-wrap">
                      <span className={`w-2 h-2 rounded-full ${online ? 'bg-emerald-500' : 'bg-muted-foreground/40'}`} />
                      <MonitorSmartphone className="w-3.5 h-3.5" />
                      <span>{device.model === 'quest_3' ? 'Quest 3' : 'Quest 2'}</span>
                      {device.serial && <span>· {device.serial}</span>}
                      {device.paired_at ? (
                        <Badge variant="outline" className="text-xs">{online ? 'Online' : 'Offline'}</Badge>
                      ) : (
                        <Badge variant="secondary" className="text-xs">Awaiting pair</Badge>
                      )}
                      {tel?.battery_percent != null && (
                        <span>· {tel.battery_percent}%{tel.is_charging ? ' ⚡' : ''}</span>
                      )}
                      <DevicePlaybackStatus pod={pod} telemetry={tel} />
                      {device.last_seen_at && (
                        <span>· Last seen {formatDistanceToNow(new Date(device.last_seen_at), { addSuffix: true })}</span>
                      )}
                      {!device.paired_at && (
                        <span className="flex items-center gap-1">
                          · Code:{' '}
                          <span>{device.pair_code_expires_at && Date.parse(device.pair_code_expires_at) > Date.now() ? 'Code issued · expires in 10 minutes or less' : 'Code expired · generate a new code'}</span>
                        </span>
                      )}
                    </div>
                  ) : (
                    <div className="text-xs text-muted-foreground">No headset paired</div>
                  )}

                  {/* Pod inventory details */}
                  <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                    {pod.pod_code && (
                      <span className="flex items-center gap-1">
                        <Tag className="w-3 h-3" />
                        <span className="font-mono">{pod.pod_code}</span>
                      </span>
                    )}
                    {pod.headset_serial && (
                      <span className="flex items-center gap-1">
                        <Hash className="w-3 h-3" /> S/N {pod.headset_serial}
                      </span>
                    )}
                    {pod.in_service_since && (
                      <span className="flex items-center gap-1">
                        <CalendarIcon className="w-3 h-3" /> Since {format(new Date(pod.in_service_since), 'd MMM yyyy')}
                      </span>
                    )}
                    {pod.health_status && (
                      <Badge variant="outline" className={cn('text-xs capitalize', HEALTH_STYLES[pod.health_status])}>
                        <HeartPulse className="w-3 h-3 mr-1" />
                        {pod.health_status}
                      </Badge>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {!device && (
                    <Button size="sm" variant="outline" onClick={() => openPairDialog(pod)}>
                      <Plug className="w-4 h-4 mr-2" /> Pair headset
                    </Button>
                  )}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="ghost" className="h-9 w-9 p-0">
                        <MoreHorizontal className="w-4 h-4" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => handleStartRename(pod)}>
                        <Pencil className="w-4 h-4 mr-2" /> Rename pod
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => openDetailsDialog(pod)}>
                        <SlidersHorizontal className="w-4 h-4 mr-2" /> Edit details
                      </DropdownMenuItem>
                      {device && (
                        <>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => openPairDialog(pod)}>
                            <Plug className="w-4 h-4 mr-2" /> Re-pair headset
                          </DropdownMenuItem>
                          {!device.paired_at && (
                            <DropdownMenuItem onClick={() => handleRegenerateCode(device.id)}>
                              <RotateCw className="w-4 h-4 mr-2" /> New pair code
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => handleUnpair(device.id)}>
                            <Link2Off className="w-4 h-4 mr-2" /> Unpair headset
                          </DropdownMenuItem>
                        </>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onClick={() => setDeletePodId(pod.id)}
                        className="text-destructive focus:text-destructive"
                      >
                        <Trash2 className="w-4 h-4 mr-2" /> Delete pod
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              </div>
            );
          })}
          {devicesLoading && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="w-3 h-3 animate-spin" /> Loading devices…
            </div>
          )}
        </div>
      )}

      {/* Create / edit details dialog */}
      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{detailsMode === 'create' ? 'Add a new pod' : `Edit ${formName} details`}</DialogTitle>
            <DialogDescription>
              {detailsMode === 'create'
                ? 'Fill in the pod name and details. Code and date are pre-filled with defaults.'
                : 'Update the pod name, headset serial, unique code, in-service date, and health status.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Pod name</Label>
              <Input
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Pod 1"
                maxLength={100}
                autoFocus
              />
            </div>

            <div className="space-y-2">
              <Label>Unique code</Label>
              <Input
                value={formCode}
                onChange={(e) => setFormCode(e.target.value)}
                placeholder="e.g. POD-001"
                maxLength={50}
                className="font-mono"
              />
            </div>

            <div className="space-y-2">
              <Label>Headset serial number (S/N)</Label>
              <Input
                value={formSerial}
                onChange={(e) => setFormSerial(e.target.value)}
                placeholder="e.g. 1WMHHA00X12345"
                maxLength={100}
              />
            </div>

            <div className="space-y-2">
              <Label>In service since</Label>
              <Popover>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      'w-full justify-start text-left font-normal',
                      !formInService && 'text-muted-foreground'
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {formInService ? format(formInService, 'PPP') : <span>Pick a date</span>}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={formInService}
                    onSelect={setFormInService}
                    initialFocus
                    className={cn('p-3 pointer-events-auto')}
                  />
                </PopoverContent>
              </Popover>
            </div>

            <div className="space-y-2">
              <Label>Health status</Label>
              <Select value={formHealth} onValueChange={(v) => setFormHealth(v as PodHealthStatus | '__none__')}>
                <SelectTrigger><SelectValue placeholder="Not set" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Not set</SelectItem>
                  {HEALTH_OPTIONS.map(opt => (
                    <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setDetailsOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveDetails} disabled={savingDetails}>
              {savingDetails && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {detailsMode === 'create' ? 'Create pod' : 'Save details'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>


      {/* Pair dialog */}
      <Dialog open={!!pairPod} onOpenChange={(o) => { if (!o) { setPairPod(null); setPairCode(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Pair headset to {pairPod?.name}</DialogTitle>
            <DialogDescription>
              Generate an 8-character code, then enter it in the companion app on the Quest headset. Codes expire after 10 minutes.
            </DialogDescription>
          </DialogHeader>

          {pairCode ? (
            <div className="text-center py-6 space-y-3">
              <div className="text-xs text-muted-foreground uppercase tracking-wider">Pair code</div>
              <div className="font-mono text-4xl font-semibold tracking-widest">{pairCode}</div>
              <Button size="sm" variant="outline" onClick={() => handleCopy(pairCode)}>
                <Copy className="w-4 h-4 mr-2" /> Copy
              </Button>
              <p className="text-xs text-muted-foreground pt-2">
                {pairExpiresAt && Date.parse(pairExpiresAt) <= Date.now() ? 'This code has expired. Close this dialog and generate a new code.' : `Enter this code on the headset. Expires ${pairExpiresAt ? new Date(pairExpiresAt).toLocaleTimeString() : 'in 10 minutes'}.`}
              </p>
            </div>
          ) : (
            <div className="space-y-3 py-2">
              <Label>Headset model</Label>
              <Select value={pairModel} onValueChange={(v) => setPairModel(v as 'quest_2' | 'quest_3')}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="quest_3">Meta Quest 3</SelectItem>
                  <SelectItem value="quest_2">Meta Quest 2</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}

          <DialogFooter>
            {pairCode ? (
              <Button onClick={() => { setPairPod(null); setPairCode(null); }}>Done</Button>
            ) : (
              <Button onClick={handleCreatePair} disabled={creatingPair}>
                {creatingPair && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
                Generate code
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete pod confirm */}
      <AlertDialog open={!!deletePodId} onOpenChange={(o) => !o && setDeletePodId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete pod "{podToDelete?.name}"?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the pod and unpairs any attached headset. Reservations and history are preserved.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (!deletePodId) return;
                const dev = deviceByPod[deletePodId];
                if (dev) await supabase.from('pod_devices').update({ pod_id: null }).eq('id', dev.id);
                await deletePod(deletePodId);
                setDeletePodId(null);
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Delete pod
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
