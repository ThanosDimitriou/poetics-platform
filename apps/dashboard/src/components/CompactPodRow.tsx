import { useState } from 'react';
import { CommandOutcomeStatus } from '@/components/CommandOutcomeStatus';
import { Pod } from '@/types/pod';
import { Experience } from '@/hooks/useExperiences';
import { PodDeviceInfo } from '@/hooks/usePodDevices';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import { PodControlActions } from '@/hooks/usePodControlActions';
import { Checkbox } from '@/components/ui/checkbox';
import { Switch } from '@/components/ui/switch';
import { Slider } from '@/components/ui/slider';
import { Progress } from '@/components/ui/progress';
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select';
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible';
import { usePodActionFeedback } from '@/hooks/usePodActionFeedback';
import { cn } from '@/lib/utils';
import {
  Play, Square, ChevronDown, Battery, BatteryCharging,
  Thermometer, Volume2, MonitorPlay, Calendar, AlertTriangle, Clock,
} from 'lucide-react';

export interface PodScheduleEntry {
  timeslot: string;
  guestName: string;
  film: string;
}

interface CompactPodRowProps {
  pod: Pod;
  device: PodDeviceInfo;
  experiences: Experience[];
  schedule: PodScheduleEntry[];
  actions: PodControlActions;
  selected: boolean;
  onToggleSelect: (podId: string) => void;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Film booked for the slot live right now (mirrors backend kiosk timeslot-first). */
function getActiveScheduleFilm(schedule: PodScheduleEntry[]): string | null {
  const now = new Date();
  const cur = now.getHours() * 60 + now.getMinutes();
  for (const entry of schedule) {
    const m = entry.timeslot.match(/^(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})$/);
    if (!m) continue;
    const start = parseInt(m[1], 10) * 60 + parseInt(m[2], 10);
    let end = parseInt(m[3], 10) * 60 + parseInt(m[4], 10);
    if (end <= start) end += 24 * 60;
    if (cur >= start && cur < end && entry.film) return entry.film;
  }
  return null;
}

export function CompactPodRow({
  pod, device, experiences, schedule, actions, selected, onToggleSelect,
}: CompactPodRowProps) {
  const feedback = usePodActionFeedback();
  const playback = usePodPlayback(pod);
  const [expanded, setExpanded] = useState(false);
  const [selectedExpId, setSelectedExpId] = useState<string>('');
  const [volume, setVolume] = useState<number>(60);

  const isOnline = device.isOnline;
  const telemetry = device.telemetry ?? null;
  const battery = telemetry?.battery_percent ?? null;
  const temperature = telemetry?.temperature_celsius ?? null;
  const lowBattery = battery != null && battery <= 20;
  const hotDevice = temperature != null && temperature >= 40;
  const BatteryIcon = telemetry?.is_charging ? BatteryCharging : Battery;

  const staleSec = Math.floor(device.telemetryStaleMs / 1000);
  const staleLabel = isOnline && staleSec >= 15 && staleSec < 45 ? `${staleSec}s ago` : isOnline && staleSec >= 45 ? `${Math.floor(staleSec / 60)}m ago` : '';

  const selectedExp = experiences.find((e) => e.id === selectedExpId) ?? null;
  const stagedExp = experiences.find((e) => e.id === pod.staged_experience_id) ?? null;

  const duration = playback?.duration ?? 0;
  const position = playback?.position ?? 0;
  const progress = playback?.progress ?? 0;
  const remaining = playback?.remainingSeconds ?? 0;
  const isActive = playback?.isActive ?? false;
  const isKiosk = pod.kiosk_mode;
  const kioskTarget = isKiosk ? (getActiveScheduleFilm(schedule) ?? stagedExp?.name ?? null) : null;

  const handleLaunch = () => {
    if (!selectedExp) return;
    void feedback(() => actions.launch(pod, selectedExp), 'Launch requested', `${selectedExp.name} queued for ${pod.name}. Awaiting headset confirmation.`);
  };
  const handleStop = () => { void feedback(() => actions.stop(pod), 'Stop requested', pod.name); };
  
  const handleVolumeCommit = (level: number) => { setVolume(level); void feedback(() => actions.setVolume(pod, level)); };

  return (
    <Collapsible
      open={expanded}
      onOpenChange={setExpanded}
      className={cn(
        'rounded-lg border bg-card transition-colors',
        selected ? 'border-primary/50 bg-primary/[0.03]' : 'border-border',
      )}
    >
      <div className="flex items-center gap-3 px-3 py-2.5">
        <Checkbox
          checked={selected}
          onCheckedChange={() => onToggleSelect(pod.id)}
          aria-label={`Select ${pod.name}`}
        />

        {/* Identity + status */}
        <div className="flex items-center gap-1.5 w-36 shrink-0 min-w-0">
          <span className="text-sm font-medium text-foreground truncate">{pod.name}</span>
          <span
            className={cn('w-1.5 h-1.5 rounded-full shrink-0', isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-muted-foreground')}
            title={isOnline ? 'Online' : 'Offline'}
          />
          {staleLabel && (
            <span className={cn('text-[10px] tabular-nums shrink-0', staleSec < 30 ? 'text-amber-400' : 'text-orange-400')}>
              {staleLabel}
            </span>
          )}
        </div>

        {/* Vitals */}
        <div className="flex items-center gap-3 w-28 shrink-0">
          <span className={cn('inline-flex items-center gap-1 text-[11px] tabular-nums', lowBattery ? 'text-destructive' : 'text-muted-foreground')}>
            <BatteryIcon className="w-3.5 h-3.5" />
            {isOnline && battery != null ? `${battery}%` : '—'}
          </span>
          <span className={cn('inline-flex items-center gap-1 text-[11px] tabular-nums', hotDevice ? 'text-destructive' : 'text-muted-foreground')}>
            <Thermometer className="w-3 h-3" />
            {isOnline && temperature != null ? `${temperature}°` : '—'}
          </span>
        </div>

        {/* Now playing */}
        <div className="flex-1 min-w-0">
          {isActive ? (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-[13px] text-foreground truncate max-w-[45%]">
                {playback?.phase === 'launching'
                  ? `Launching… ${playback?.experienceName ?? '—'}`
                  : playback?.phase === 'intro'
                    ? `Intro · ${playback?.experienceName ?? '—'}`
                    : playback?.experienceName ?? '—'}
              </span>
              {duration > 0 && playback?.phase !== 'launching' && (
                <>
                  <Progress
                    value={progress}
                    className={cn(
                      "h-1 flex-1 max-w-[120px]",
                      playback?.phase === 'intro' ? "[&>div]:bg-[hsl(var(--launch-pending))]" : "[&>div]:bg-primary"
                    )}
                  />
                  <span className={cn('text-[10px] font-mono tabular-nums', playback?.isOvertime ? 'text-destructive' : 'text-muted-foreground')}>
                    -{formatClock(remaining)}
                  </span>
                </>
              )}
              {!playback?.verified && playback?.phase !== 'launching' && (
                <span className="text-[10px] text-[hsl(var(--launch-pending))]">unverified</span>
              )}
            </div>
          ) : playback?.phase === 'error' ? (
            <div className="flex items-center gap-2 min-w-0 text-destructive">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="text-[12px] truncate">
                Playback error{playback.experienceName ? ` · ${playback.experienceName}` : ''}
              </span>
            </div>
          ) : isKiosk ? (
            <span className="inline-flex items-center gap-1.5 text-[13px] min-w-0">
              <MonitorPlay className="w-3.5 h-3.5 text-primary shrink-0" />
              <span className="text-[10px] uppercase tracking-wider text-muted-foreground shrink-0">Kiosk</span>
              <span className="text-foreground truncate">{kioskTarget ?? 'Nothing staged'}</span>
            </span>
          ) : (
            <span className="text-[13px] text-muted-foreground/50">Idle</span>
          )}
        </div>

        {/* Inline launch picker — hidden for wake-driven kiosk pods */}
        {!isKiosk && (
          <div className="hidden lg:block w-44 shrink-0">
            <Select value={selectedExpId} onValueChange={setSelectedExpId}>
              <SelectTrigger className="h-8 text-xs bg-card-raised border-border">
                <SelectValue placeholder="Experience…" />
              </SelectTrigger>
              <SelectContent>
                {experiences.map((exp) => (
                  <SelectItem key={exp.id} value={exp.id}>{exp.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {/* Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {!isKiosk && (
            <IconBtn onClick={handleLaunch} disabled={!selectedExp || !isOnline || isActive} title="Launch" tone="primary">
              <Play className="w-3.5 h-3.5" fill="currentColor" />
            </IconBtn>
          )}
          <IconBtn onClick={handleStop} disabled={!isOnline} title="Stop">
            <Square className="w-3.5 h-3.5" fill="currentColor" />
          </IconBtn>

          <button
            onClick={() => setExpanded((v) => !v)}
            className="h-8 w-8 flex items-center justify-center rounded-md text-muted-foreground hover:text-foreground hover:bg-foreground/5 transition-colors"
            title="Details"
            aria-label="Toggle details"
          >
            <ChevronDown className={cn('w-4 h-4 transition-transform', expanded && 'rotate-180')} />
          </button>
        </div>
      </div>

      <CommandOutcomeStatus deviceId={device.device.id} className="px-3 pb-2" />
      <CollapsibleContent>
        <div className="border-t border-border grid grid-cols-1 md:grid-cols-2 md:divide-x divide-border bg-background/30">

          {/* Left column — primary controls */}
          <div className="p-4 md:p-5 flex flex-col gap-6">
            {/* Mobile launch picker — hidden for wake-driven kiosk pods */}
            {!isKiosk && (
              <div className="lg:hidden space-y-2">
                <span className="text-[10px] font-bold tracking-[0.1em] text-muted-foreground uppercase">Manual launch</span>
                <Select value={selectedExpId} onValueChange={setSelectedExpId}>
                  <SelectTrigger className="h-9 bg-card-raised border-border">
                    <SelectValue placeholder="Experience…" />
                  </SelectTrigger>
                  <SelectContent>
                    {experiences.map((exp) => (
                      <SelectItem key={exp.id} value={exp.id}>{exp.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}

            {/* Volume */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[10px] font-bold tracking-[0.1em] text-muted-foreground uppercase">
                  <Volume2 className="w-3.5 h-3.5" /> Volume
                </span>
                <span className="text-[11px] font-semibold text-primary tabular-nums">{volume}%</span>
              </div>
              <Slider
                value={[volume]} min={0} max={100} step={5} disabled={!isOnline}
                onValueChange={(v) => setVolume(v[0])}
                onValueCommit={(v) => handleVolumeCommit(v[0])}
              />
            </div>

            {/* Kiosk */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-2 text-[10px] font-bold tracking-[0.1em] text-muted-foreground uppercase">
                  <MonitorPlay className="w-3.5 h-3.5" /> Kiosk mode
                </span>
                <Switch checked={pod.kiosk_mode} onCheckedChange={(c) => { void feedback(() => actions.setKiosk(pod, c)); }} />
              </div>
              {pod.kiosk_mode && (
                <div className="space-y-1.5">
                  <Select value={pod.staged_experience_id ?? '__none__'} onValueChange={(v) => { void feedback(() => actions.setStaged(pod, v === '__none__' ? null : v)); }}>
                    <SelectTrigger className="h-9 bg-card-raised border-border">
                      <SelectValue placeholder="Stage experience…" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No staged experience</SelectItem>
                      {experiences.map((exp) => (
                        <SelectItem key={exp.id} value={exp.id}>{exp.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {stagedExp && (
                    <div className="flex items-center gap-1.5 px-0.5">
                      <span className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider">Staged:</span>
                      <span className="text-[10px] text-primary font-medium">{stagedExp.name}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Right column — schedule */}
          <div className="p-4 md:p-5 flex flex-col">
            <div className="flex items-center gap-2 mb-3 text-muted-foreground">
              <Calendar className="w-3.5 h-3.5" />
              <span className="text-[10px] font-bold tracking-[0.1em] uppercase">Today's schedule</span>
            </div>
            {schedule.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-center rounded-xl border border-dashed border-border bg-foreground/[0.02] px-6 py-8 min-h-[120px]">
                <span className="w-9 h-9 rounded-full bg-foreground/5 flex items-center justify-center mb-2.5">
                  <Clock className="w-4 h-4 text-muted-foreground/40" />
                </span>
                <p className="text-[12px] text-muted-foreground/50 italic">No timeslots booked.</p>
              </div>
            ) : (
              <div className="space-y-1 max-h-44 overflow-y-auto pr-0.5">
                {schedule.map((entry, i) => (
                  <div key={`${entry.timeslot}-${i}`} className="flex items-center gap-2 text-[11px] rounded-md bg-card-raised border border-border px-2.5 py-1.5">
                    <span className="font-mono tabular-nums text-foreground shrink-0">{entry.timeslot.split('-')[0]}</span>
                    <span className="text-foreground truncate flex-1">{entry.guestName || '—'}</span>
                    {entry.film && <span className="text-muted-foreground truncate max-w-[40%]">{entry.film}</span>}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  );
}

function IconBtn({
  children, onClick, disabled, title, tone = 'default',
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title: string;
  tone?: 'default' | 'primary';
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      aria-label={title}
      className={cn(
        'h-8 w-8 flex items-center justify-center rounded-md transition-all disabled:opacity-40 disabled:pointer-events-none',
        tone === 'primary'
          ? 'bg-primary text-primary-foreground hover:brightness-110'
          : 'bg-foreground/5 border border-border text-muted-foreground hover:bg-foreground/10 hover:text-foreground',
      )}
    >
      {children}
    </button>
  );
}
