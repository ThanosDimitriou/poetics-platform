import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';
import { Activity, Radio, RadioTower, AlertTriangle, Loader2, WifiOff, KeyRound, Clock, Layers } from 'lucide-react';
import { usePodLiveChannel, type PodLiveStatus, type PodLiveAuthState } from '@/hooks/usePodLiveChannel';
import { usePodDevices } from '@/hooks/usePodDevices';
import { removeOfflineMutation } from '@/lib/offlineQueue';
import { useOfflineQueue, useOfflineScope } from '@/hooks/useOfflineScope';
import { DEVICE_CLOCK_SKEW_MS } from '@/lib/deviceFreshness';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { AlertDialog, AlertDialogTrigger, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogAction, AlertDialogCancel } from '@/components/ui/alert-dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';

function formatAgo(ms: number): string {
  if (ms < 1000) return 'just now';
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  return `${h}h ago`;
}

const STATUS_META: Record<
  PodLiveStatus,
  { label: string; dot: string; text: string }
> = {
  idle: { label: 'Idle', dot: 'bg-muted-foreground', text: 'text-muted-foreground' },
  connecting: { label: 'Connecting', dot: 'bg-status-inactive', text: 'text-status-inactive' },
  connected: { label: 'Subscribed', dot: 'bg-status-active', text: 'text-status-active' },
  error: { label: 'Disconnected', dot: 'bg-status-error', text: 'text-status-error' },
};

const AUTH_META: Record<
  PodLiveAuthState,
  { label: string; text: string }
> = {
  unknown: { label: 'Checking…', text: 'text-muted-foreground' },
  present: { label: 'Token present', text: 'text-status-active' },
  absent: { label: 'No token', text: 'text-status-error' },
};

interface RealtimeHealthIndicatorProps {
  className?: string;
  /** Browser online/offline state from usePods. */
  isConnected?: boolean;
  /** Pending optimistic updates being synced from usePods. */
  hasPendingUpdates?: boolean;
}

export function RealtimeHealthIndicator({
  className,
  isConnected = true,
  hasPendingUpdates = false,
}: RealtimeHealthIndicatorProps) {
  const { byPodId } = usePodDevices();
  const { status, presence, authState, lastTokenCheckAt } = usePodLiveChannel(byPodId.size > 0);
  const [now, setNow] = useState(Date.now());
  const scope = useOfflineScope();
  const queue = useOfflineQueue();
  const offlineCount = queue.length;
  const blocked = queue.find(m => m.lastError);

  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(i);
  }, []);

  const meta = STATUS_META[status];
  const authMeta = AUTH_META[authState];
  const tokenCheckAgoMs = lastTokenCheckAt != null ? now - lastTokenCheckAt : null;
  const heartbeatAges = Array.from(byPodId.values()).map(info => info.telemetryStaleMs)
    .filter(age => Number.isFinite(age) && age >= -DEVICE_CLOCK_SKEW_MS).map(age => Math.max(0, age));
  const telemetryAgoMs = heartbeatAges.length ? Math.min(...heartbeatAges) : null;
  // Telemetry is authenticated through HTTP heartbeats. Device broadcasts on
  // the shared control channel are intentionally disallowed by its RLS policy.
  const anyPlaying = Array.from(byPodId.values()).some(info =>
    info.telemetry?.playback_state === 'playing' || info.telemetry?.playback_state === 'loading');
  const telemetryStale = anyPlaying && telemetryAgoMs != null && telemetryAgoMs > 45_000;
  const effectiveLiveDevices = Array.from(byPodId.values()).filter((info) => info.isOnline || info.telemetryStaleMs < 12_000).length;

  // The compact trigger reflects the most urgent state first:
  // syncing > browser offline > realtime channel status.
  const triggerLabel = !isConnected
      ? (offlineCount > 0 ? `Offline (${offlineCount})` : 'Offline')
      : (offlineCount > 0 ? `Pending (${offlineCount})` : hasPendingUpdates ? 'Syncing' : 'Realtime');
  const triggerText = hasPendingUpdates
    ? 'text-status-inactive'
    : !isConnected
      ? 'text-status-error'
      : meta.text;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex items-center gap-2 rounded-full border border-border/60 px-2.5 py-1 text-xs font-medium transition-colors hover:bg-secondary/60',
            className,
          )}
          title="Realtime device channel health"
        >
          {hasPendingUpdates ? (
            <Loader2 className="h-3 w-3 animate-spin text-status-inactive" />
          ) : !isConnected ? (
            <WifiOff className="h-3 w-3 text-status-error" />
          ) : (
            <span className="relative flex h-2 w-2">
              {status === 'connected' && (
                <span className={cn('absolute inline-flex h-full w-full animate-ping rounded-full opacity-75', meta.dot)} />
              )}
              <span className={cn('relative inline-flex h-2 w-2 rounded-full', meta.dot)} />
            </span>
          )}
          <span className={cn('hidden sm:inline', triggerText)}>{triggerLabel}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 p-4">
        <div className="flex items-center gap-2">
          <RadioTower className="h-4 w-4 text-muted-foreground" />
          <span className="text-sm font-medium">Connection health</span>
        </div>

        <div className="mt-3 space-y-2.5 text-sm">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Activity className="h-3.5 w-3.5" />
              Sync
            </span>
            <span
              className={cn(
                'flex items-center gap-1.5 font-medium',
                hasPendingUpdates
                  ? 'text-status-inactive'
                  : isConnected
                    ? 'text-status-active'
                    : 'text-status-error',
              )}
            >
              {offlineCount > 0 ? (blocked ? 'Needs review' : 'Pending sync') : hasPendingUpdates
                ? 'Syncing…'
                : isConnected
                  ? 'Up to date'
                  : 'Reconnecting…'}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Radio className="h-3.5 w-3.5" />
              Subscription
            </span>
            <span className={cn('flex items-center gap-1.5 font-medium', meta.text)}>
              <span className={cn('h-2 w-2 rounded-full', meta.dot)} />
              {meta.label}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <KeyRound className="h-3.5 w-3.5" />
              Auth token
            </span>
            <span className={cn('flex items-center gap-1.5 font-medium', authMeta.text)}>
              {authMeta.label}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Clock className="h-3.5 w-3.5" />
              Last token check
            </span>
            <span
              className={cn(
                'font-medium',
                tokenCheckAgoMs == null ? 'text-muted-foreground' : 'text-foreground',
              )}
            >
              {tokenCheckAgoMs != null ? formatAgo(tokenCheckAgoMs) : 'Never'}
            </span>
          </div>



          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Activity className="h-3.5 w-3.5" />
              Last heartbeat
            </span>
            <span
              className={cn(
                'font-medium',
                telemetryStale
                  ? 'text-status-error'
                  : telemetryAgoMs == null
                    ? 'text-muted-foreground'
                    : 'text-foreground',
              )}
            >
              {telemetryStale
                ? formatAgo(telemetryAgoMs!)
                : telemetryAgoMs != null
                  ? formatAgo(telemetryAgoMs)
                    : effectiveLiveDevices > 0
                      ? 'Awaiting heartbeat'
                    : 'None yet'}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <RadioTower className="h-3.5 w-3.5" />
              On live channel
            </span>
            <span
              className={cn(
                'font-medium',
                presence.size > 0 ? 'text-status-active' : 'text-muted-foreground',
              )}
              title="Devices actually joined to the realtime presence channel (fast path)"
            >
              {presence.size}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <RadioTower className="h-3.5 w-3.5" />
              Online (DB)
            </span>
            <span
              className="font-medium text-foreground"
              title="Devices considered online via the database heartbeat fallback"
            >
              {effectiveLiveDevices}
            </span>
          </div>

          <div className="flex items-center justify-between">
            <span className="flex items-center gap-2 text-muted-foreground">
              <Layers className="h-3.5 w-3.5" />
              Offline mutations
            </span>
            <span
              className={cn(
                'font-medium',
                offlineCount > 0 ? 'text-status-inactive' : 'text-foreground',
              )}
            >
              {offlineCount > 0 ? `${offlineCount} pending` : 'Synced'}
            </span>
          </div>

          {offlineCount > 0 && (
            <div className="flex flex-col gap-2">
              {blocked && <Alert variant="destructive">
                <AlertTitle>Change needs review</AlertTitle>
                <AlertDescription>{blocked.type.replace(/_/g, ' ')} · {blocked.entityId}: {blocked.lastError}</AlertDescription>
              </Alert>}
              <Button variant="outline" size="sm" disabled={!isConnected} onClick={() => window.dispatchEvent(new Event('poetics:offline_retry'))}>Retry synchronization</Button>
              {blocked && scope && <AlertDialog>
                <AlertDialogTrigger asChild><Button variant="ghost" size="sm">Discard blocked change</Button></AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>Discard this unsynchronized change?</AlertDialogTitle>
                    <AlertDialogDescription>This removes the local change for {blocked.entityId}. Check the server record before admitting a guest again. Other queued changes are kept.</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Keep change</AlertDialogCancel>
                    <AlertDialogAction onClick={() => { removeOfflineMutation(scope, blocked.id); window.dispatchEvent(new Event('poetics:offline_retry')); }}>Discard change</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>}
            </div>
          )}

          {status === 'connected' && presence.size === 0 && effectiveLiveDevices > 0 && (
            <div className="mt-1 flex items-start gap-2 rounded-md bg-status-inactive/10 px-2.5 py-2 text-xs text-status-inactive">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              A device is online but has not joined the control channel. Commands
              are delivered through authenticated heartbeat polling.
            </div>
          )}
        </div>

        {telemetryStale && status === 'connected' && (
          <div className="mt-3 flex items-start gap-2 rounded-md bg-status-error/10 px-2.5 py-2 text-xs text-status-error">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              Playback telemetry is stale. Confirm headset connectivity before issuing another launch.
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
