import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import {
  PanelRight, PanelRightClose, Battery, BatteryCharging, Thermometer,
  Wifi, WifiOff, Square, RotateCw, Pause, Play,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Pod } from '@/types/pod';
import { usePodDevices, PodDeviceInfo } from '@/hooks/usePodDevices';
import { useExperiences } from '@/hooks/useExperiences';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import { enqueueDeviceCommandForPod, DeviceCommand } from '@/lib/deviceCommands';
import { useToast } from '@/hooks/use-toast';
import { useOrganizationId } from '@/hooks/useOrganization';

interface PodOverviewSidebarProps {
  pods: Pod[];
  collapsed: boolean;
  onCollapsedChange: (collapsed: boolean) => void;
  operatorName: string;
  onClearPod?: (podId: string) => void;
}

function formatClock(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Live telemetry-driven card for a single pod. */
function PodControlCard({
  pod,
  info,
  experienceName,
  operatorName,
  onClearPod,
}: {
  pod: Pod;
  info: PodDeviceInfo | null;
  experienceName: string | null;
  operatorName: string;
  onClearPod?: (podId: string) => void;
}) {
  const { toast } = useToast();
  const organizationId = useOrganizationId();

  const isOnline = info?.isOnline ?? false;
  const telemetry = info?.telemetry ?? null;
  const battery = telemetry?.battery_percent ?? null;
  const temperature = telemetry?.temperature_celsius ?? null;
  const lowBattery = battery != null && battery <= 20;
  const hotDevice = temperature != null && temperature >= 40;
  const BatteryIcon = telemetry?.is_charging ? BatteryCharging : Battery;

  // Device-trusted playback — same source of truth (with stall detection) as the
  // main dashboard. When the headset keeps heartbeating "playing" but its position
  // is frozen, this hook stops reporting it as active.
  const playback = usePodPlayback(pod);
  const rawState = telemetry?.playback_state ?? 'idle';

  const hasActivity = playback?.isActive ?? false;
  const duration = playback?.duration ?? 0;
  const position = playback?.position ?? 0;
  const progress = playback?.progress ?? 0;
  const remaining = playback?.remainingSeconds ?? 0;

  const sendCommand = async (command: DeviceCommand, payload: Record<string, unknown> = {}) => {
    if (!info) return;
    try {
      const delivery = await enqueueDeviceCommandForPod(pod.id, command, payload, operatorName, organizationId);
      toast({ title: pod.name, description: delivery.status === 'queued'
        ? `“${command}” queued. Awaiting headset confirmation.`
        : 'No headset paired; no command was sent.' });
    } catch (error) {
      toast({ title: 'Command could not be queued', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    }
  };

  // Label shown to operators — surface a stalled headset instead of a false "playing".
  const displayState = hasActivity
    ? (playback?.phase === 'launching' ? 'loading' : playback?.phase ?? rawState)
    : rawState === 'playing'
    ? 'asleep'
    : rawState;

  return (
    <div
      className={cn(
        'p-2.5 rounded-lg border transition-colors',
        !isOnline
          ? 'border-border bg-card opacity-70'
          : hotDevice
          ? 'border-destructive/40 bg-destructive/5'
          : hasActivity
          ? 'border-[hsl(var(--status-active)/0.3)] bg-[hsl(var(--status-active)/0.03)]'
          : 'border-border bg-card'
      )}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-foreground">{pod.name}</span>
        <span
          className={cn(
            'inline-flex items-center gap-1 text-[10px] font-medium',
            isOnline ? 'text-emerald-500' : 'text-muted-foreground'
          )}
          title={isOnline ? 'Headset online' : 'Headset offline'}
        >
          {isOnline ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3 opacity-70" />}
          {isOnline ? 'Online' : 'Offline'}
        </span>
      </div>

      {!info ? (
        <p className="mt-1.5 text-[10px] text-muted-foreground/70">No headset paired</p>
      ) : !isOnline ? (
        <p className="mt-1.5 text-[10px] text-muted-foreground/70">No live data — headset offline</p>
      ) : (
        <>
          {/* Live vitals */}
          <div className="mt-2 flex items-center gap-3">
            <span
              className={cn(
                'inline-flex items-center gap-1 text-[11px] font-medium tabular-nums',
                lowBattery ? 'text-destructive' : 'text-foreground'
              )}
            >
              <BatteryIcon className="w-3.5 h-3.5" />
              {battery != null ? `${battery}%` : '—'}
            </span>
            <span
              className={cn(
                'inline-flex items-center gap-1 text-[11px] font-medium tabular-nums',
                hotDevice ? 'text-destructive' : 'text-foreground'
              )}
            >
              <Thermometer className="w-3.5 h-3.5" />
              {temperature != null ? `${temperature}°C` : '—'}
            </span>
          </div>

          {/* Playback */}
          {hasActivity ? (
            <div className="mt-2 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-foreground font-medium truncate">
                  {experienceName ?? 'Experience'}
                </span>
                <Badge
                  variant="outline"
                  className="text-[9px] px-1 py-0 capitalize border-current/30"
                >
                  {displayState}
                </Badge>
              </div>
              {duration > 0 && (
                <>
                  <Progress value={progress} className="h-1.5 [&>div]:bg-primary" />
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-muted-foreground">
                    <span>{formatClock(position)}</span>
                    <span>-{formatClock(remaining)}</span>
                  </div>
                </>
              )}
            </div>
          ) : (
            <p className="mt-2 text-[10px] text-muted-foreground capitalize">{displayState}</p>
          )}

          {/* Control center */}
          <div className="mt-2.5 flex items-center gap-1">
            {displayState === 'playing' ? (
              <Button
                variant="ghost" size="sm"
                className="h-7 px-2 text-[10px] text-muted-foreground hover:text-foreground flex-1"
                onClick={() => sendCommand('pause')}
              >
                <Pause className="w-3 h-3 mr-1" /> Pause
              </Button>
            ) : displayState === 'paused' ? (
              <Button
                variant="ghost" size="sm"
                className="h-7 px-2 text-[10px] text-emerald-500 hover:text-emerald-400 flex-1"
                onClick={() => sendCommand('resume')}
              >
                <Play className="w-3 h-3 mr-1" /> Resume
              </Button>
            ) : null}
            <Button
              variant="ghost" size="sm"
              className="h-7 px-2 text-[10px] text-muted-foreground hover:text-destructive flex-1"
              onClick={() => (onClearPod ? onClearPod(pod.id) : sendCommand('stop'))}
            >
              <Square className="w-3 h-3 mr-1" /> Stop
            </Button>
            <Button
              variant="ghost" size="sm"
              className="h-7 px-2 text-[10px] text-muted-foreground hover:text-foreground flex-1"
              onClick={() => sendCommand('reboot')}
            >
              <RotateCw className="w-3 h-3 mr-1" /> Reboot
            </Button>
          </div>

        </>
      )}
    </div>
  );
}

export function PodOverviewSidebar({
  pods,
  collapsed,
  onCollapsedChange,
  operatorName,
  onClearPod,
}: PodOverviewSidebarProps) {
  const { byPodId } = usePodDevices();
  const { experiences } = useExperiences();
  const sortedPods = [...pods].sort((a, b) => a.sort_order - b.sort_order);
  const onlineCount = sortedPods.filter(p => byPodId.get(p.id)?.isOnline).length;

  if (collapsed) {
    return (
      <div className="w-12 flex-shrink-0 bg-card border-l border-border flex flex-col items-center py-4 gap-4">
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onCollapsedChange(false)}
          className="h-8 w-8 p-0"
        >
          <PanelRight className="w-4 h-4" />
        </Button>
        {onlineCount > 0 && (
          <Badge className="bg-emerald-500 text-background text-[10px] px-1.5 py-0">
            {onlineCount}
          </Badge>
        )}
      </div>
    );
  }

  return (
    <div className="w-64 flex-shrink-0 bg-card border-l border-border flex flex-col h-full overflow-hidden">
      <div className="p-4 border-b border-border flex items-center justify-between">
        <div className="flex flex-col">
          <span className="text-sm font-medium text-foreground">Pods Control</span>
          <span className="text-[10px] text-muted-foreground">{onlineCount} headset{onlineCount === 1 ? '' : 's'} online</span>
        </div>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => onCollapsedChange(true)}
          className="h-8 w-8 p-0"
        >
          <PanelRightClose className="w-4 h-4" />
        </Button>
      </div>

      <div className="p-3 space-y-2 overflow-y-auto flex-1">
        {sortedPods.map(pod => {
          const info = byPodId.get(pod.id) ?? null;
          const expId = info?.telemetry?.current_experience_id ?? null;
          const experienceName = expId ? experiences.find(e => e.id === expId)?.name ?? null : null;
          return (
            <PodControlCard
              key={pod.id}
              pod={pod}
              info={info}
              experienceName={experienceName}
              operatorName={operatorName}
              onClearPod={onClearPod}
            />
          );
        })}
      </div>
    </div>
  );
}
