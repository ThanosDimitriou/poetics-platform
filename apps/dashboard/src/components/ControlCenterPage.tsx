import { useEffect, useMemo, useState } from 'react';
import { usePods } from '@/hooks/usePods';
import { usePodDevices, PodDeviceInfo } from '@/hooks/usePodDevices';
import { useExperiences, Experience } from '@/hooks/useExperiences';
import { useEvents } from '@/hooks/useEvents';
import { useEventExperiences } from '@/hooks/useEventExperiences';
import { useTimeslots, TimeslotReservation } from '@/hooks/useTimeslots';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import { usePodControlActions, PodControlActions } from '@/hooks/usePodControlActions';
import { usePodActionFeedback } from '@/hooks/usePodActionFeedback';
import type { DeviceCommandDelivery } from '@/lib/deviceCommands';
import { Pod } from '@/types/pod';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';

import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import {
  Popover, PopoverContent, PopoverTrigger,
} from '@/components/ui/popover';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { CompactPodRow, PodScheduleEntry } from '@/components/CompactPodRow';
import { CommandOutcomeStatus } from '@/components/CommandOutcomeStatus';
import { VirtualizedPodGrid } from '@/components/VirtualizedPodGrid';
import { EmptyState } from '@/components/EmptyState';
import { useToast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';
import {
  Play, Pause, Square, MonitorPlay, Volume2, LayoutGrid, List, PanelLeft,
  Battery, BatteryCharging, Thermometer, Calendar, PlayCircle, X,
  ChevronDown, AlertTriangle, Film, Captions,
} from 'lucide-react';

interface ControlCenterPageProps {
  operatorName: string;
  onManageDevices?: () => void;
}

type Density = 'detail' | 'comfortable' | 'compact';
type StatusFilter = 'all' | 'online' | 'offline' | 'playing' | 'idle' | 'kiosk';
type SortKey = 'order' | 'name' | 'battery' | 'status';

const DENSITY_KEY = 'control-center-density';
const FILTER_KEY = 'control-center-filter';
const DETAIL_POD_KEY = 'control-center-detail-pod';

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * The film booked for the slot that is live right now, from a pod's schedule.
 * Mirrors the backend kiosk resolver (timeslot-first) so the operator sees the
 * exact experience the headset will auto-play on its next wake.
 */
function getActiveScheduleFilm(schedule: PodScheduleEntry[]): string | null {
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  for (const entry of schedule) {
    const m = entry.timeslot.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!m) continue;
    const start = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    let end = parseInt(m[3], 10) * 60 + parseInt(m[4], 10);
    if (end <= start) end += 24 * 60; // overnight slot
    if (cur >= start && cur < end && entry.film) return entry.film;
  }
  return null;
}

/** Build a per-pod, time-ordered schedule from the active event's reservations. */
function buildScheduleByPod(reservations: TimeslotReservation[]): Map<string, PodScheduleEntry[]> {
  const byPod = new Map<string, PodScheduleEntry[]>();
  for (const res of reservations) {
    for (const assign of res.assignments) {
      const entry: PodScheduleEntry = {
        timeslot: assign.timeslot,
        guestName: res.guest_name,
        film: res.film,
      };
      const list = byPod.get(assign.pod_id) ?? [];
      list.push(entry);
      byPod.set(assign.pod_id, list);
    }
  }
  for (const list of byPod.values()) {
    list.sort((a, b) => a.timeslot.localeCompare(b.timeslot));
  }
  return byPod;
}

function isPodPlaying(info: PodDeviceInfo | undefined): boolean {
  if (!info?.isOnline) return false;
  // Prefer the instant live-presence signal (re-tracked on every state change)
  // so the playing count/filter flips the moment a film starts, instead of
  // waiting for the ~10s DB heartbeat to catch up.
  const live = info.livePlaybackState;
  if (live === 'playing' || live === 'loading' || live === 'paused') return true;
  const state = info.telemetry?.playback_state;
  return state === 'playing' || state === 'loading' || state === 'paused';
}

export function ControlCenterPage({ operatorName, onManageDevices }: ControlCenterPageProps) {
  const { pods, updatePod } = usePods();
  const { byPodId } = usePodDevices();
  const { experiences } = useExperiences();
  const { activeEvent } = useEvents();
  const { assignedExperienceIds } = useEventExperiences(activeEvent?.id);
  const { reservations } = useTimeslots(activeEvent?.id);
  const { toast } = useToast();

  const actions = usePodControlActions(operatorName, updatePod);

  const [density, setDensity] = useState<Density>(
    () => (localStorage.getItem(DENSITY_KEY) as Density) || 'detail',
  );
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(
    () => (localStorage.getItem(FILTER_KEY) as StatusFilter) || 'all',
  );
  const [experienceFilter, setExperienceFilter] = useState<string>('all');
  const [sortKey, setSortKey] = useState<SortKey>('order');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detailPodId, setDetailPodId] = useState<string | null>(
    () => localStorage.getItem(DETAIL_POD_KEY) || null,
  );
  const [bulkExpId, setBulkExpId] = useState<string>('');
  const [bulkVolume, setBulkVolume] = useState<number>(60);

  useEffect(() => { localStorage.setItem(DENSITY_KEY, density); }, [density]);
  useEffect(() => { localStorage.setItem(FILTER_KEY, statusFilter); }, [statusFilter]);
  useEffect(() => {
    if (detailPodId) localStorage.setItem(DETAIL_POD_KEY, detailPodId);
    else localStorage.removeItem(DETAIL_POD_KEY);
  }, [detailPodId]);


  const scheduleByPod = useMemo(() => buildScheduleByPod(reservations), [reservations]);

  const availableExperiences = useMemo(() => {
    const active = experiences.filter((e) => e.status === 'active');
    if (!activeEvent || assignedExperienceIds.length === 0) return active;
    return active.filter((e) => assignedExperienceIds.includes(e.id));
  }, [experiences, activeEvent, assignedExperienceIds]);

  // Only pods with a paired headset are controllable here.
  const pairedPods = useMemo(() => {
    return [...pods]
      .filter((p) => byPodId.has(p.id))
      .sort((a, b) => a.sort_order - b.sort_order);
  }, [pods, byPodId]);

  // Fleet vitals
  const vitals = useMemo(() => {
    let online = 0, playing = 0, lowBattery = 0, hot = 0;
    for (const p of pairedPods) {
      const info = byPodId.get(p.id);
      if (info?.isOnline) {
        online++;
        if (isPodPlaying(info)) playing++;
        const batt = info.telemetry?.battery_percent;
        const temp = info.telemetry?.temperature_celsius;
        if (batt != null && batt <= 20) lowBattery++;
        if (temp != null && temp >= 40) hot++;
      }
    }
    return { online, playing, lowBattery, hot, total: pairedPods.length };
  }, [pairedPods, byPodId]);

  // Filter + sort
  const visiblePods = useMemo(() => {
    let list = pairedPods.filter((p) => {
      if (experienceFilter !== 'all' && p.staged_experience_id !== experienceFilter) return false;
      const info = byPodId.get(p.id);
      const online = info?.isOnline ?? false;
      const playing = isPodPlaying(info);
      switch (statusFilter) {
        case 'online': return online;
        case 'offline': return !online;
        case 'playing': return playing;
        case 'idle': return online && !playing;
        case 'kiosk': return p.kiosk_mode;
        default: return true;
      }
    });
    list = [...list].sort((a, b) => {
      switch (sortKey) {
        case 'name': return a.name.localeCompare(b.name);
        case 'battery': {
          const ba = byPodId.get(a.id)?.telemetry?.battery_percent ?? 999;
          const bb = byPodId.get(b.id)?.telemetry?.battery_percent ?? 999;
          return ba - bb;
        }
        case 'status': {
          const sa = byPodId.get(a.id)?.isOnline ? 0 : 1;
          const sb = byPodId.get(b.id)?.isOnline ? 0 : 1;
          return sa - sb || a.sort_order - b.sort_order;
        }
        default: return a.sort_order - b.sort_order;
      }
    });
    return list;
  }, [pairedPods, byPodId, experienceFilter, statusFilter, sortKey]);

  // Keep selection in sync with what's actually visible/paired.
  const selectedPods = useMemo(
    () => pairedPods.filter((p) => selected.has(p.id)),
    [pairedPods, selected],
  );

  // Keep the detail-view selection valid: default to the first visible pod.
  const detailPod = useMemo(
    () => visiblePods.find((p) => p.id === detailPodId) ?? null,
    [visiblePods, detailPodId],
  );
  useEffect(() => {
    if (density !== 'detail') return;
    if (!detailPod && visiblePods.length > 0) setDetailPodId(visiblePods[0].id);
  }, [density, detailPod, visiblePods]);

  const toggleSelect = (podId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(podId)) {
        next.delete(podId);
      } else {
        next.add(podId);
      }
      return next;
    });
  };
  const selectAllVisible = () => setSelected(new Set(visiblePods.map((p) => p.id)));
  const selectOnlineVisible = () =>
    setSelected(new Set(visiblePods.filter((p) => byPodId.get(p.id)?.isOnline).map((p) => p.id)));
  const clearSelection = () => setSelected(new Set());

  const allVisibleSelected = visiblePods.length > 0 && visiblePods.every((p) => selected.has(p.id));

  // Esc clears selection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') clearSelection(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- Bulk actions ----
  const onlineSelected = selectedPods.filter((p) => byPodId.get(p.id)?.isOnline);
  const offlineCount = selectedPods.length - onlineSelected.length;

  const runBulk = async (targets: Pod[], action: (pod: Pod) => Promise<DeviceCommandDelivery | void>, title: string) => {
    const results = await Promise.allSettled(targets.map(action));
    const failed = results.filter((r) => r.status === 'rejected');
    const unpaired = results.filter((r) => r.status === 'fulfilled' && r.value && r.value.status === 'unpaired').length;
    const succeeded = results.length - failed.length - unpaired;
    const firstError = failed.find((r) => r.status === 'rejected')?.reason;
    toast({
      title: failed.length ? `${title}: ${failed.length} failed` : title,
      description: `${succeeded} saved${unpaired ? ` · ${unpaired} unpaired (manual only)` : ''}${offlineCount ? ` · ${offlineCount} headset(s) offline` : ''}. ${firstError instanceof Error ? firstError.message : 'Commands await headset confirmation.'}`,
      variant: failed.length ? 'destructive' : 'default',
    });
  };
  const bulkLaunch = () => {
    const exp = availableExperiences.find((e) => e.id === bulkExpId);
    if (!exp) { toast({ title: 'Pick an experience first' }); return; }
    void runBulk(onlineSelected, (p) => actions.launch(p, exp), 'Launch requests');
  };
  const bulkStop = () => {
    void runBulk(selectedPods, actions.stop, 'Stop requests');
  };
  const bulkPause = () => {
    void runBulk(onlineSelected, actions.pause, 'Pause requests');
  };
  const bulkResume = () => {
    void runBulk(onlineSelected, actions.resume, 'Resume requests');
  };
  const bulkVolumeCommit = (level: number) => {
    setBulkVolume(level);
    void runBulk(onlineSelected, (p) => actions.setVolume(p, level), 'Volume requests');
  };
  const bulkKiosk = (enabled: boolean) => {
    void runBulk(selectedPods, (p) => actions.setKiosk(p, enabled), `Kiosk ${enabled ? 'enable' : 'disable'} requests`);
  };

  return (
    <div className="flex flex-col h-full gap-5">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 flex-wrap shrink-0">
        <div>
          <h1 className="text-2xl font-medium text-foreground">Control Center</h1>
          <p className="text-sm text-muted-foreground mt-1">
            Every headset's live telemetry, schedule, and controls in one place — drive any pod with or without a timeslot.
          </p>
        </div>
        {pairedPods.length > 0 && (
          <div className="flex items-center gap-3">
            <FleetVitals vitals={vitals} />
            <ToggleGroup
              type="single"
              value={density}
              onValueChange={(v) => v && setDensity(v as Density)}
              className="border border-border rounded-md p-0.5"
            >
              <ToggleGroupItem value="detail" className="h-7 px-2 data-[state=on]:bg-secondary" aria-label="Detail view">
                <PanelLeft className="w-4 h-4" />
              </ToggleGroupItem>
              <ToggleGroupItem value="comfortable" className="h-7 px-2 data-[state=on]:bg-secondary" aria-label="Comfortable view">
                <LayoutGrid className="w-4 h-4" />
              </ToggleGroupItem>
              <ToggleGroupItem value="compact" className="h-7 px-2 data-[state=on]:bg-secondary" aria-label="Compact view">
                <List className="w-4 h-4" />
              </ToggleGroupItem>
            </ToggleGroup>
          </div>
        )}
      </div>

      {pairedPods.length === 0 ? (
        <EmptyState
          icon="map"
          title="No paired headsets"
          description="Pair a headset to a pod from the Pods page to control it here."
          action={onManageDevices ? { label: 'Go to Pods', onClick: onManageDevices } : undefined}
        />
      ) : (
        <>
          {/* Toolbar */}
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <ToggleGroup
              type="single"
              value={statusFilter}
              onValueChange={(v) => v && setStatusFilter(v as StatusFilter)}
              className="flex-wrap gap-1"
            >
              {(['all', 'online', 'offline', 'playing', 'idle', 'kiosk'] as StatusFilter[]).map((f) => (
                <ToggleGroupItem
                  key={f}
                  value={f}
                  className="h-9 px-3 text-xs capitalize border border-border data-[state=on]:bg-secondary data-[state=on]:text-foreground"
                >
                  {f === 'kiosk' ? 'Kiosk' : f}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>

            <Select value={experienceFilter} onValueChange={setExperienceFilter}>
              <SelectTrigger className="h-9 w-[160px] bg-card border-border text-xs">
                <SelectValue placeholder="All experiences" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All experiences</SelectItem>
                {availableExperiences.map((exp) => (
                  <SelectItem key={exp.id} value={exp.id}>{exp.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={sortKey} onValueChange={(v) => setSortKey(v as SortKey)}>
              <SelectTrigger className="h-9 w-[140px] bg-card border-border text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="order">Sort: Default</SelectItem>
                <SelectItem value="name">Sort: Name</SelectItem>
                <SelectItem value="battery">Sort: Battery</SelectItem>
                <SelectItem value="status">Sort: Status</SelectItem>
              </SelectContent>
            </Select>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 text-xs">
                  <div className={`mr-2 h-4 w-4 rounded border ${allVisibleSelected ? 'bg-primary border-primary' : 'border-input'} flex items-center justify-center`}>
                    {allVisibleSelected && <svg className="h-3 w-3 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>}
                  </div>
                  Select
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={selectAllVisible}>Select all visible</DropdownMenuItem>
                <DropdownMenuItem onClick={selectOnlineVisible}>Select online only</DropdownMenuItem>
                <DropdownMenuItem onClick={clearSelection}>Clear selection</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Bulk action bar */}
          {selectedPods.length > 0 && (
            <div className="shrink-0 z-20 flex items-center gap-2 flex-wrap rounded-lg border border-primary/40 bg-card-raised/95 backdrop-blur px-3 py-2 shadow-lg">
              <span className="text-sm font-medium text-foreground">
                {selectedPods.length} selected
                {offlineCount > 0 && <span className="text-muted-foreground font-normal"> · {offlineCount} offline</span>}
              </span>
              <div className="h-5 w-px bg-border mx-1" />

              <Select value={bulkExpId} onValueChange={setBulkExpId}>
                <SelectTrigger className="h-8 w-44 text-xs bg-card border-border">
                  <SelectValue placeholder="Experience…" />
                </SelectTrigger>
                <SelectContent>
                  {availableExperiences.map((exp) => (
                    <SelectItem key={exp.id} value={exp.id}>{exp.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button size="sm" className="h-8 text-xs" onClick={bulkLaunch} disabled={onlineSelected.length === 0}>
                <Play className="w-3.5 h-3.5 mr-1" fill="currentColor" /> Launch
              </Button>
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={bulkPause} disabled={onlineSelected.length === 0}>
                <Pause className="w-3.5 h-3.5 mr-1" /> Pause
              </Button>
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={bulkResume} disabled={onlineSelected.length === 0}>
                <Play className="w-3.5 h-3.5 mr-1" /> Resume
              </Button>
              <Button size="sm" variant="outline" className="h-8 text-xs" onClick={bulkStop}>
                <Square className="w-3.5 h-3.5 mr-1" fill="currentColor" /> Stop
              </Button>

              <Popover>
                <PopoverTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8 text-xs" disabled={onlineSelected.length === 0}>
                    <Volume2 className="w-3.5 h-3.5 mr-1" /> Volume
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-56">
                  <div className="flex items-center justify-between mb-3">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Volume</span>
                    <span className="text-xs font-bold text-primary tabular-nums">{bulkVolume}%</span>
                  </div>
                  <Slider
                    value={[bulkVolume]} min={0} max={100} step={5}
                    onValueChange={(v) => setBulkVolume(v[0])}
                    onValueCommit={(v) => bulkVolumeCommit(v[0])}
                  />
                </PopoverContent>
              </Popover>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button size="sm" variant="outline" className="h-8 text-xs">
                    <MonitorPlay className="w-3.5 h-3.5 mr-1" /> Kiosk
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end">
                  <DropdownMenuItem onClick={() => bulkKiosk(true)}>Enable kiosk mode</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => bulkKiosk(false)}>Disable kiosk mode</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <Button size="sm" variant="ghost" className="h-8 text-xs ml-auto" onClick={clearSelection}>
                <X className="w-3.5 h-3.5 mr-1" /> Clear
              </Button>
            </div>
          )}

          {visiblePods.length === 0 ? (
            <EmptyState icon="map" title="No matching pods" description="Adjust your filters to see headsets." />
          ) : density === 'detail' ? (
            <div className="flex-1 min-h-0 flex gap-4">
              {/* Left — scrollable single-column pod list, bucketed by connection */}
              <div className="w-64 shrink-0 overflow-y-auto pr-1 -mr-1 space-y-3">
                {([
                  { key: 'online', label: 'Online', pods: visiblePods.filter((p) => byPodId.get(p.id)?.isOnline) },
                  { key: 'offline', label: 'Offline', pods: visiblePods.filter((p) => !byPodId.get(p.id)?.isOnline) },
                ] as const).map((bucket) => bucket.pods.length > 0 && (
                  <div key={bucket.key} className="space-y-1.5">
                    <div className="flex items-center gap-2 px-1">
                      <span className={cn('w-1.5 h-1.5 rounded-full', bucket.key === 'online' ? 'bg-emerald-400' : 'bg-muted-foreground')} />
                      <span className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/60">
                        {bucket.label}
                      </span>
                      <span className="text-[10px] tabular-nums text-muted-foreground/40">{bucket.pods.length}</span>
                    </div>
                    {bucket.pods.map((pod) => (
                      <PodListItem
                        key={pod.id}
                        pod={pod}
                        device={byPodId.get(pod.id)!}
                        schedule={scheduleByPod.get(pod.id) ?? []}
                        active={pod.id === detailPodId}
                        selected={selected.has(pod.id)}
                        onToggleSelect={toggleSelect}
                        onSelect={() => setDetailPodId(pod.id)}
                      />
                    ))}
                  </div>
                ))}
              </div>
              {/* Right — full expanded card */}
              <div className="flex-1 min-w-0 overflow-y-auto">
                {detailPod ? (
                  <HeadsetControlCard
                    key={detailPod.id}
                    pod={detailPod}
                    device={byPodId.get(detailPod.id)!}
                    experiences={availableExperiences}
                    schedule={scheduleByPod.get(detailPod.id) ?? []}
                    actions={actions}
                    selected={selected.has(detailPod.id)}
                    onToggleSelect={toggleSelect}
                    showSelect={false}
                  />
                ) : (
                  <EmptyState icon="map" title="Select a pod" description="Pick a pod from the list to see its full controls." />
                )}
              </div>
            </div>
          ) : (
            <VirtualizedPodGrid
              key={density}
              items={visiblePods}
              getKey={(pod) => pod.id}
              density={density}
              className="flex-1 min-h-0 -mx-1 px-1"
              renderItem={(pod) =>
                density === 'compact' ? (
                  <CompactPodRow
                    pod={pod}
                    device={byPodId.get(pod.id)!}
                    experiences={availableExperiences}
                    schedule={scheduleByPod.get(pod.id) ?? []}
                    actions={actions}
                    selected={selected.has(pod.id)}
                    onToggleSelect={toggleSelect}
                  />
                ) : (
                  <HeadsetControlCard
                    pod={pod}
                    device={byPodId.get(pod.id)!}
                    experiences={availableExperiences}
                    schedule={scheduleByPod.get(pod.id) ?? []}
                    actions={actions}
                    selected={selected.has(pod.id)}
                    onToggleSelect={toggleSelect}
                  />
                )
              }
            />
          )}
        </>
      )}
    </div>
  );
}

function FleetVitals({ vitals }: { vitals: { online: number; playing: number; lowBattery: number; hot: number; total: number } }) {
  return (
    <div className="flex items-center gap-2 text-xs text-muted-foreground">
      <Badge variant="secondary" className="text-xs">{vitals.online}/{vitals.total} online</Badge>
      <span className="hidden sm:inline">·</span>
      <span className="hidden sm:inline tabular-nums">{vitals.playing} playing</span>
      {vitals.lowBattery > 0 && (
        <Badge variant="outline" className="text-xs border-destructive/40 text-destructive">{vitals.lowBattery} low batt</Badge>
      )}
      {vitals.hot > 0 && (
        <Badge variant="outline" className="text-xs border-destructive/40 text-destructive">{vitals.hot} hot</Badge>
      )}
    </div>
  );
}

interface CardProps {
  pod: Pod;
  device: PodDeviceInfo;
  experiences: Experience[];
  schedule: PodScheduleEntry[];
  actions: PodControlActions;
  selected: boolean;
  onToggleSelect: (podId: string) => void;
  showSelect?: boolean;
}

function HeadsetControlCard({ pod, device, experiences, schedule, actions, selected, onToggleSelect, showSelect = true }: CardProps) {
  const feedback = usePodActionFeedback();
  const playback = usePodPlayback(pod);
  const [selectedExpId, setSelectedExpId] = useState<string>('');
  const [volume, setVolume] = useState<number>(60);
  

  const selectedExp = experiences.find((e) => e.id === selectedExpId) ?? null;
  const stagedExp = experiences.find((e) => e.id === pod.staged_experience_id) ?? null;
  const isOnline = device.isOnline;

  const telemetry = device.telemetry ?? null;
  const battery = telemetry?.battery_percent ?? null;
  const temperature = telemetry?.temperature_celsius ?? null;
  const lowBattery = battery != null && battery <= 20;
  const hotDevice = temperature != null && temperature >= 40;
  const BatteryIcon = telemetry?.is_charging ? BatteryCharging : Battery;

  const staleSec = Math.floor(device.telemetryStaleMs / 1000);
  const staleLabel = isOnline && staleSec >= 15 && staleSec < 45 ? `${staleSec}s ago` : isOnline && staleSec >= 45 ? `${Math.floor(staleSec / 60)}m ago` : '';

  const duration = playback?.duration ?? 0;
  const position = playback?.position ?? 0;
  const progress = playback?.progress ?? 0;
  const remaining = playback?.remainingSeconds ?? 0;
  // In free (non-kiosk) mode a session is "in progress" while the headset is
  // launching/playing/paused. While that's true the operator must not be able to
  // pick another film or launch over it — the primary button becomes Stop.
  const isActive = playback?.isActive ?? false;

  const handleLaunch = () => {
    if (!selectedExp) return;
    void feedback(() => actions.launch(pod, selectedExp), 'Launch requested', `${selectedExp.name} queued for ${pod.name}. Awaiting headset confirmation.`);
  };
  const handleStop = () => { void feedback(() => actions.stop(pod), 'Stop requested', pod.name); };
  const handlePause = () => { void feedback(() => actions.pause(pod), 'Pause requested', pod.name); };
  const handleResume = () => { void feedback(() => actions.resume(pod), 'Resume requested', pod.name); };
  
  
  const handleVolumeCommit = (level: number) => { setVolume(level); void feedback(() => actions.setVolume(pod, level)); };

  const kiosk = pod.kiosk_mode;

  return (
    <Card
      className={cn(
        'h-full border-border bg-card flex flex-col overflow-hidden transition-shadow',
        selected && 'ring-1 ring-primary/50',
        kiosk && 'border-primary/40 ring-1 ring-primary/20 shadow-[0_0_24px_-8px_hsl(var(--primary)/0.35)]'
      )}
    >
      <CardContent className="p-0 flex flex-col flex-1">
        {/* Header */}
        <div className="p-4 pb-3 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            {showSelect && (
              <Checkbox
                checked={selected}
                onCheckedChange={() => onToggleSelect(pod.id)}
                aria-label={`Select ${pod.name}`}
              />
            )}
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              <h3 className="text-base font-semibold tracking-tight text-foreground truncate">{pod.name}</h3>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 text-[10px] font-medium px-1.5 py-0.5 rounded-full border shrink-0',
                  isOnline
                    ? 'text-emerald-400 bg-emerald-400/10 border-emerald-400/20'
                    : 'text-muted-foreground bg-muted/40 border-border'
                )}
              >
                <span className={cn('w-1 h-1 rounded-full', isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-muted-foreground')} />
                {isOnline ? 'ONLINE' : 'OFFLINE'}
              </span>
              {kiosk && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full border border-primary/30 bg-primary/10 text-primary shrink-0">
                  <MonitorPlay className="w-2.5 h-2.5" /> Kiosk
                </span>
              )}
              {pod.subtitle_enabled && (
                <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-full border border-border bg-foreground/5 text-muted-foreground shrink-0">
                  <Captions className="w-2.5 h-2.5" /> CC{pod.subtitle_language ? ` · ${pod.subtitle_language}` : ''}
                </span>
              )}
              {staleLabel && (
                <span className={cn('text-[10px] tabular-nums shrink-0', staleSec < 30 ? 'text-amber-400' : 'text-orange-400')}>
                  {staleLabel}
                </span>
              )}
            </div>
          </div>

          {/* Vitals cluster: battery + temperature grouped together */}
          <div className="flex items-center gap-1.5 shrink-0">
            <div className="flex items-center gap-1.5 bg-card-raised border border-border rounded-full pl-2 pr-2.5 py-0.5">
              <BatteryIcon className={cn('w-3.5 h-3.5', lowBattery ? 'text-destructive' : 'text-muted-foreground')} />
              <span className="text-[11px] font-bold text-foreground/70 tabular-nums">
                {isOnline && battery != null ? `${battery}%` : '—'}
              </span>
            </div>
            <div
              className={cn(
                'inline-flex items-center gap-1 bg-card-raised border rounded-full px-2 py-0.5 text-[11px] font-medium tabular-nums',
                hotDevice ? 'border-destructive/40 text-destructive' : 'border-border text-muted-foreground'
              )}
              title="Device temperature"
            >
              <Thermometer className="w-3 h-3" />
              {isOnline && temperature != null ? `${temperature}°` : '—'}
            </div>
          </div>
        </div>

        <CommandOutcomeStatus deviceId={device.device.id} className="px-4 pb-3" />
        {/* Body — split: controls (3/4) + today's schedule (1/4) */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-5 gap-4 px-4 pb-3">
          {/* Left column — live state + controls */}
          <div className="md:col-span-3 flex flex-col gap-3 min-w-0">
            {/* Live state — compact strip */}
            <div className="bg-card-raised border border-border rounded-lg px-3 py-2.5">
              {playback?.isActive ? (
                <div className="w-full">
                  <div className="flex items-center gap-2">
                    <span className={cn(
                      'w-1.5 h-1.5 rounded-full animate-pulse shrink-0',
                      playback.phase === 'intro' ? 'bg-[hsl(var(--launch-pending))]' : 'bg-primary'
                    )} />
                    <span className="text-[10px] uppercase tracking-widest text-muted-foreground">
                      {playback.phase === 'launching'
                        ? 'Launching'
                        : playback.phase === 'intro'
                        ? 'Intro Playing'
                        : 'Now Playing'}
                    </span>
                    {playback.phase !== 'intro' && !playback.verified && (
                      <span className="text-[10px] text-[hsl(var(--launch-pending))]">Unverified</span>
                    )}
                    <span className="text-[13px] font-medium text-foreground truncate ml-auto">
                      {playback.phase === 'intro'
                        ? `Intro · ${playback.experienceName ?? '—'}`
                        : playback.experienceName ?? '—'}
                    </span>
                  </div>
                  {duration > 0 && playback.phase !== 'launching' && (
                    <div className="mt-2 space-y-1">
                      <Progress value={progress} className="h-1 [&>div]:bg-primary" />
                      <div className="flex items-center justify-between text-[10px] font-mono tabular-nums">
                        <span className="text-muted-foreground">{formatClock(position)}</span>
                        <span className={playback.isOvertime ? 'text-destructive' : 'text-muted-foreground'}>
                          -{formatClock(remaining)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ) : playback?.phase === 'error' ? (
                <div className="flex items-center gap-2 text-destructive min-w-0">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium uppercase tracking-widest">Playback error</div>
                    {playback.experienceName && (
                      <div className="text-[12px] text-foreground truncate">{playback.experienceName}</div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-muted-foreground/50">
                  <PlayCircle className="w-4 h-4" />
                  <span className="text-[11px] font-medium uppercase tracking-widest">Idle</span>
                </div>
              )}
            </div>

            {/* Controls — kiosk pods are wake-driven, so no manual launch/select */}
            {pod.kiosk_mode ? (
              <div className="space-y-3">
                {/* Single source of truth: auto-play target = active slot film, else staged fallback */}
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/60 ml-0.5">
                    Active experience
                  </p>
                  <Select
                    value={pod.staged_experience_id ?? '__none__'}
                    onValueChange={(v) => { void feedback(() => actions.setStaged(pod, v === '__none__' ? null : v)); }}
                  >
                    <SelectTrigger className="h-auto w-full bg-foreground/5 border-border rounded-lg p-3 [&>svg]:hidden">
                      <div className="flex items-center justify-between w-full gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center shrink-0">
                            <Film className="w-4 h-4 text-primary" />
                          </span>
                          <div className="min-w-0 text-left">
                            <p className="text-[13px] font-medium text-foreground truncate">
                              {getActiveScheduleFilm(schedule) ?? stagedExp?.name ?? 'Nothing staged'}
                            </p>
                            <p className="text-[11px] text-muted-foreground/60">Auto-plays on wake</p>
                          </div>
                        </div>
                        <ChevronDown className="w-4 h-4 text-muted-foreground/40 shrink-0" />
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No staged experience</SelectItem>
                      {experiences.map((exp) => (
                        <SelectItem key={exp.id} value={exp.id}>{exp.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {playback?.phase === 'paused' ? (
                    <button
                      onClick={handleResume}
                      disabled={!isOnline}
                      className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold uppercase transition-all hover:bg-emerald-500/20 disabled:opacity-40 disabled:pointer-events-none"
                    >
                      <Play className="w-3.5 h-3.5" fill="currentColor" /> Resume
                    </button>
                  ) : (
                    <button
                      onClick={handlePause}
                      disabled={!isOnline || !isActive}
                      className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-foreground/5 border border-border text-muted-foreground text-[11px] font-bold uppercase transition-all hover:bg-foreground/10 hover:text-foreground disabled:opacity-40 disabled:pointer-events-none"
                    >
                      <Pause className="w-3.5 h-3.5" /> Pause
                    </button>
                  )}
                  <button
                    onClick={handleStop}
                    disabled={!isOnline}
                    className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-foreground/5 border border-border text-muted-foreground text-[11px] font-bold uppercase transition-all hover:bg-foreground/10 hover:text-destructive disabled:opacity-40 disabled:pointer-events-none"
                  >
                    <Square className="w-3.5 h-3.5" fill="currentColor" /> Stop
                  </button>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        disabled={!isOnline}
                        className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-foreground/5 border border-border text-muted-foreground text-[11px] font-bold uppercase transition-all hover:bg-foreground/10 hover:text-foreground disabled:opacity-40 disabled:pointer-events-none"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> Vol <span className="tabular-nums">{volume}</span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-56">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Volume</span>
                        <span className="text-xs font-bold text-primary tabular-nums">{volume}%</span>
                      </div>
                      <Slider
                        value={[volume]} min={0} max={100} step={5}
                        onValueChange={(v) => setVolume(v[0])}
                        onValueCommit={(v) => handleVolumeCommit(v[0])}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* Experience selector — same elevated styling as kiosk */}
                <div className="space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/60 ml-0.5">
                    Experience
                  </p>
                  <Select value={selectedExpId} onValueChange={setSelectedExpId} disabled={isActive}>
                    <SelectTrigger className="h-auto w-full bg-foreground/5 border-border rounded-lg p-3 [&>svg]:hidden disabled:opacity-100 disabled:cursor-not-allowed">
                      <div className="flex items-center justify-between w-full gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-8 h-8 rounded bg-primary/10 flex items-center justify-center shrink-0">
                            <Film className="w-4 h-4 text-primary" />
                          </span>
                          <div className="min-w-0 text-left">
                            <p className="text-[13px] font-medium text-foreground truncate">
                              {isActive
                                ? (playback?.experienceName ?? selectedExp?.name ?? 'Now playing')
                                : (selectedExp?.name ?? 'Select experience')}
                            </p>
                            <p className="text-[11px] text-muted-foreground/60">
                              {isActive
                                ? 'Stop to change experience'
                                : selectedExp
                                  ? (selectedExp.duration_minutes > 0 ? `${selectedExp.duration_minutes}m · ready to launch` : 'Ready to launch')
                                  : 'Pick a film to launch'}
                            </p>
                          </div>
                        </div>
                        {!isActive && <ChevronDown className="w-4 h-4 text-muted-foreground/40 shrink-0" />}
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      {experiences.map((exp) => (
                        <SelectItem key={exp.id} value={exp.id}>
                          {exp.name}
                          {exp.duration_minutes > 0 ? ` · ${exp.duration_minutes}m` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {isActive ? (
                    <>
                      {playback?.phase === 'paused' ? (
                        <button
                          onClick={handleResume}
                          disabled={!isOnline}
                          className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-400 text-[11px] font-bold uppercase transition-all hover:bg-emerald-500/25 disabled:opacity-40 disabled:pointer-events-none"
                        >
                          <Play className="w-3.5 h-3.5" fill="currentColor" /> Resume
                        </button>
                      ) : (
                        <button
                          onClick={handlePause}
                          disabled={!isOnline}
                          className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-foreground/5 border border-border text-muted-foreground text-[11px] font-bold uppercase transition-all hover:bg-foreground/10 hover:text-foreground disabled:opacity-40 disabled:pointer-events-none"
                        >
                          <Pause className="w-3.5 h-3.5" /> Pause
                        </button>
                      )}
                      <button
                        onClick={handleStop}
                        disabled={!isOnline}
                        className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-destructive/15 border border-destructive/40 text-destructive text-[11px] font-bold uppercase transition-all hover:bg-destructive/25 disabled:opacity-40 disabled:pointer-events-none"
                      >
                        <Square className="w-3.5 h-3.5" fill="currentColor" /> Stop
                      </button>
                    </>
                  ) : (
                    <button
                      onClick={handleLaunch}
                      disabled={!selectedExp || !isOnline}
                      className="col-span-2 flex items-center justify-center gap-1.5 h-9 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold uppercase transition-all hover:brightness-110 disabled:opacity-40 disabled:pointer-events-none shadow-[0_0_15px_hsl(var(--primary)/0.15)]"
                    >
                      <Play className="w-3.5 h-3.5" fill="currentColor" /> Play
                    </button>
                  )}
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        disabled={!isOnline}
                        className="flex items-center justify-center gap-1.5 h-9 rounded-lg bg-foreground/5 border border-border text-muted-foreground text-[11px] font-bold uppercase transition-all hover:bg-foreground/10 hover:text-foreground disabled:opacity-40 disabled:pointer-events-none"
                      >
                        <Volume2 className="w-3.5 h-3.5" /> <span className="tabular-nums">{volume}</span>
                      </button>
                    </PopoverTrigger>
                    <PopoverContent className="w-56">
                      <div className="flex items-center justify-between mb-3">
                        <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Volume</span>
                        <span className="text-xs font-bold text-primary tabular-nums">{volume}%</span>
                      </div>
                      <Slider
                        value={[volume]} min={0} max={100} step={5}
                        onValueChange={(v) => setVolume(v[0])}
                        onValueCommit={(v) => handleVolumeCommit(v[0])}
                      />
                    </PopoverContent>
                  </Popover>
                </div>
              </div>
            )}

            {/* Subtitles — per-pod preference, applied on next launch / kiosk wake
                and pushed live to online headsets. Language options are intentionally
                limited to the safe default until headsets report real track metadata. */}
            <div className="space-y-1.5 rounded-lg border border-border bg-card-raised px-3 py-2.5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Captions className={cn('w-3.5 h-3.5', pod.subtitle_enabled ? 'text-primary' : 'text-muted-foreground')} />
                  <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground/60">Subtitles</p>
                </div>
                <Switch
                  checked={pod.subtitle_enabled}
                  onCheckedChange={(c) => { void feedback(() => actions.setSubtitles(pod, { enabled: c })); }}
                  aria-label="Toggle subtitles"
                />
              </div>
              {pod.subtitle_enabled && (() => {
                const tracks = telemetry?.subtitle_tracks ?? [];
                // Ensure a currently-selected language that the headset no longer
                // reports still appears so the operator can see/keep it.
                const current = pod.subtitle_language?.trim();
                const options = current && !tracks.some((t) => t.toLowerCase() === current.toLowerCase())
                  ? [current, ...tracks]
                  : tracks;
                return (
                  <>
                    <Select
                      value={pod.subtitle_language || 'auto'}
                      onValueChange={(v) =>
                        void feedback(() => actions.setSubtitles(pod, { enabled: true, language: v === 'auto' ? null : v }))
                      }
                    >
                      <SelectTrigger className="h-8 w-full bg-foreground/5 border-border text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">Auto / default track</SelectItem>
                        {options.map((track) => (
                          <SelectItem key={track} value={track}>{track}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-[10px] text-muted-foreground/50 leading-tight">
                      {options.length > 0
                        ? 'Language tracks reported by this headset. The selection applies on the next launch.'
                        : 'No subtitle tracks reported by this headset yet — the default track is used until it reports them.'}
                    </p>
                  </>
                );
              })()}
            </div>
          </div>

          {/* Right column — today's schedule, expanded + scrollable */}
          <div className="md:col-span-2 flex flex-col min-h-0 md:border-l md:border-border md:pl-4">
            <div className="flex items-center gap-2 text-muted-foreground mb-2 shrink-0">
              <Calendar className="w-3.5 h-3.5" />
              <span className="text-[11px] font-semibold uppercase tracking-wider">Today's schedule</span>
              <Badge variant="secondary" className="text-[10px] h-4 px-1.5">{schedule.length}</Badge>
            </div>
            {schedule.length === 0 ? (
              <div className="flex-1 min-h-0 flex items-center justify-center rounded-lg border border-dashed border-border p-3">
                <p className="text-[12px] text-muted-foreground/40 italic text-center">No timeslots booked for this pod.</p>
              </div>
            ) : (
              <div className="space-y-1 flex-1 min-h-0 overflow-y-auto">
                {schedule.map((entry, i) => (
                  <div
                    key={`${entry.timeslot}-${i}`}
                    className="flex items-center gap-2 text-[11px] rounded-md bg-card-raised border border-border px-2 py-1"
                  >
                    <span className="font-mono tabular-nums text-foreground shrink-0">
                      {entry.timeslot.split('-')[0]}
                    </span>
                    <span className="text-foreground truncate flex-1">{entry.guestName || '—'}</span>
                    {entry.film && (
                      <span className="text-muted-foreground truncate max-w-[40%]">{entry.film}</span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>


        {/* Kiosk — compact footer toggle (target is set above in the Active experience block) */}
        <div className={cn('px-4 py-3 border-t border-border mt-auto', kiosk ? 'bg-primary/[0.04]' : 'bg-foreground/[0.02]')}>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <MonitorPlay className={cn('w-4 h-4 shrink-0', kiosk ? 'text-primary' : 'text-muted-foreground')} />
              <div>
                <p className="text-[13px] font-medium text-foreground">Kiosk mode</p>
                <p className="text-[10px] text-muted-foreground/60 leading-tight">No manual launch required</p>
              </div>
            </div>
            <Switch checked={pod.kiosk_mode} onCheckedChange={(c) => { void feedback(() => actions.setKiosk(pod, c)); }} />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

interface PodListItemProps {
  pod: Pod;
  device: PodDeviceInfo;
  schedule: PodScheduleEntry[];
  active: boolean;
  selected: boolean;
  onToggleSelect: (podId: string) => void;
  onSelect: () => void;
}

function PodListItem({ pod, device, schedule, active, selected, onToggleSelect, onSelect }: PodListItemProps) {
  const playback = usePodPlayback(pod);
  const isOnline = device.isOnline;
  const battery = device.telemetry?.battery_percent ?? null;
  const lowBattery = battery != null && battery <= 20;
  const BatteryIcon = device.telemetry?.is_charging ? BatteryCharging : Battery;
  const kiosk = pod.kiosk_mode;

  const statusLabel = playback?.isActive
    ? playback.phase === 'intro'
      ? `Intro · ${playback.experienceName ?? 'experience'}`
      : (playback.experienceName ?? 'Playing')
    : playback?.phase === 'error'
      ? 'Playback error'
      : kiosk
        ? (getActiveScheduleFilm(schedule) ?? 'Kiosk · staged')
        : 'Idle';

  return (
    <div
      className={cn(
        'w-full rounded-lg border px-3 py-2.5 transition-colors flex items-start gap-2.5',
        active
          ? 'border-primary/50 bg-primary/[0.06]'
          : 'border-border bg-card hover:bg-foreground/[0.03]',
      )}
    >
      <Checkbox
        checked={selected}
        onCheckedChange={() => onToggleSelect(pod.id)}
        aria-label={`Select ${pod.name}`}
        className="mt-0.5 shrink-0"
      />
      <button onClick={onSelect} className="flex-1 min-w-0 text-left">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={cn('w-1.5 h-1.5 rounded-full shrink-0', isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-muted-foreground')}
          />
          <span className="text-sm font-medium text-foreground truncate flex-1">{pod.name}</span>
          {kiosk && <MonitorPlay className="w-3.5 h-3.5 text-primary shrink-0" />}
          <span className={cn('inline-flex items-center gap-1 text-[10px] tabular-nums shrink-0', lowBattery ? 'text-destructive' : 'text-muted-foreground')}>
            <BatteryIcon className="w-3.5 h-3.5" />
            {isOnline && battery != null ? `${battery}%` : '—'}
          </span>
        </div>
        <div className="flex items-center gap-1.5 mt-1 pl-3.5 min-w-0">
          {playback?.isActive && <span className="w-1 h-1 rounded-full bg-primary animate-pulse shrink-0" />}
          <span className={cn('text-[11px] truncate', playback?.phase === 'error' ? 'text-destructive' : playback?.isActive ? 'text-foreground/70' : 'text-muted-foreground/50')}>
            {statusLabel}
          </span>
        </div>
      </button>
    </div>
  );
}
