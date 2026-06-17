import { useState, useEffect, memo } from 'react';
import { Pod, SetupRequest } from '@/types/pod';
import { SetupRequestBadge } from './SetupRequestBadge';
import { PodCountdownBadge } from './PodCountdownBadge';
import { Card, CardContent } from '@/components/ui/card';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';
import { Calendar, Clock, CheckCircle, MonitorPlay } from 'lucide-react';
import { OperatorMode } from '@/types/pod';
import { Badge } from '@/components/ui/badge';
import { usePodCountdown } from '@/hooks/usePodCountdown';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import { usePodDevice } from '@/hooks/usePodDevices';
import { useExperiences } from '@/hooks/useExperiences';
import { PodDeviceBadge } from './PodDeviceBadge';

// Helper to calculate minutes until a timeslot starts
function getMinutesUntilTimeslot(timeslot: string): number | null {
  const startTime = timeslot.split('-')[0]; // e.g., "14:30"
  const [hours, minutes] = startTime.split(':').map(Number);
  
  const now = new Date();
  const target = new Date();
  target.setHours(hours, minutes, 0, 0);
  
  const diffMs = target.getTime() - now.getTime();
  return Math.floor(diffMs / 60000); // Convert to minutes
}

// Format minutes into human-readable string
function formatTimeUntil(minutes: number): string {
  if (minutes < 0) return 'Now';
  if (minutes === 0) return 'Now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
}

export interface NextReservation {
  guestName: string;
  film: string;
  timeslot: string;
}

export interface CompletedSetup {
  completedBy: string;
  completedAt: string;
}

interface PodCardProps {
  pod: Pod;
  onClick: () => void;
  operatorMode: OperatorMode;
  setupRequests?: SetupRequest[];
  nextReservation?: NextReservation | null;
  completedSetup?: CompletedSetup | null;
}

function PodCardImpl({ 
  pod, 
  onClick, 
  operatorMode, 
  setupRequests = [],
  nextReservation,
  completedSetup
}: PodCardProps) {
  const updatedAgo = formatDistanceToNow(new Date(pod.updated_at), { addSuffix: true });
  const hasSetupRequest = setupRequests.length > 0;
  const hasPendingSetup = setupRequests.some(r => r.status === 'pending');
  const countdown = usePodCountdown(pod);
  const playback = usePodPlayback(pod);
  const device = usePodDevice(pod.id);
  const { experiences } = useExperiences();
  const stagedExperienceName = pod.staged_experience_id
    ? experiences.find((e) => e.id === pod.staged_experience_id)?.name ?? null
    : null;
  // What a kiosk pod will auto-play on its next wake: the live timeslot target
  // (kept synced in selected_experience) wins, else the operator-staged one.
  const kioskTargetName = (pod.selected_experience || '').trim() || stagedExperienceName;

  // State for countdown timer
  const [minutesUntil, setMinutesUntil] = useState<number | null>(
    nextReservation ? getMinutesUntilTimeslot(nextReservation.timeslot) : null
  );

  // Update countdown every minute
  useEffect(() => {
    if (!nextReservation) {
      setMinutesUntil(null);
      return;
    }

    const update = () => {
      setMinutesUntil(getMinutesUntilTimeslot(nextReservation.timeslot));
    };
    
    update();
    const interval = setInterval(update, 60000); // Update every minute
    return () => clearInterval(interval);
  }, [nextReservation]);

  return (
    <Card 
      className={cn(
        "cursor-pointer card-hover border-border bg-card animate-fade-in h-full flex flex-col",
        "transition-all duration-200 hover:scale-[1.02]",
        hasPendingSetup && "border-[hsl(var(--launch-pending)/0.6)] ring-1 ring-[hsl(var(--launch-pending)/0.2)]"
      )}
      onClick={onClick}
    >
      <CardContent className="p-4 sm:p-5 flex flex-col flex-1">
        <div className="flex items-start justify-between gap-3 mb-3">
          <h3 className="text-lg sm:text-xl font-semibold text-foreground truncate">
            {pod.name}
          </h3>
          <div className="flex items-center gap-2 flex-shrink-0 flex-wrap justify-end">
            {hasSetupRequest && (
              <SetupRequestBadge requests={setupRequests} size="sm" />
            )}
            {pod.kiosk_mode && (
              <Badge
                variant="secondary"
                className="text-xs px-1.5 py-0 gap-1 border border-primary/40 text-primary"
                title="Kiosk mode: headset auto-plays on wake"
              >
                <MonitorPlay className="w-3 h-3" />
                Kiosk
              </Badge>
            )}
            <PodDeviceBadge info={device} />
          </div>
        </div>

        {pod.kiosk_mode && kioskTargetName && !playback?.isActive && (
          <div className="mb-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <MonitorPlay className="w-3 h-3 text-primary" />
            <span className="uppercase tracking-wider">Auto-play:</span>
            <span className="text-foreground font-medium">{kioskTargetName}</span>
          </div>
        )}

        {playback?.isActive && playback.experienceName && (
          <div className="mb-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground uppercase tracking-wider">
                {playback.phase === 'launching'
                  ? 'Launching'
                  : playback.phase === 'intro'
                  ? 'Intro Playing'
                  : 'Now Playing'}
              </span>
              {playback.phase !== 'intro' && !playback.verified && (
                <span
                  className="text-[10px] font-medium text-[hsl(var(--launch-pending))]"
                  title="The headset hasn't confirmed this yet — showing operator intent"
                >
                  Unverified
                </span>
              )}
            </div>
            <p className="text-sm sm:text-base text-foreground font-medium mt-0.5">
              {playback.phase === 'intro' ? `Intro · ${playback.experienceName}` : playback.experienceName}
            </p>
            {playback.phase === 'launching' ? (
              <p className="mt-1 text-xs text-muted-foreground">Waiting for the headset to start…</p>
            ) : playback.phase === 'intro' ? (
              <p className="mt-1 text-xs text-[hsl(var(--launch-pending))]">Intro plays before the experience starts</p>
            ) : countdown ? (
              <div className="mt-2">
                <PodCountdownBadge countdown={countdown} variant="full" />
              </div>
            ) : null}
          </div>
        )}

        {/* Next reservation display */}
        {nextReservation && (
          <div className="mb-3 p-2 rounded-md bg-secondary/50 border border-border/50">
            <div className="flex items-center justify-between mb-1">
              <div className="flex items-center gap-1.5">
                <Calendar className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs text-muted-foreground uppercase tracking-wider">Next Guest</span>
              </div>
              {minutesUntil !== null && (
                <Badge 
                  variant={minutesUntil <= 5 ? "destructive" : minutesUntil <= 15 ? "default" : "secondary"} 
                  className="text-xs px-1.5 py-0 font-mono"
                >
                  {minutesUntil <= 0 ? 'NOW' : `in ${formatTimeUntil(minutesUntil)}`}
                </Badge>
              )}
            </div>
            <p className="text-sm font-medium text-foreground">{nextReservation.guestName}</p>
            {nextReservation.film && (
              <p className="text-xs text-muted-foreground">{nextReservation.film}</p>
            )}
            <div className="flex items-center gap-1 mt-1">
              <Clock className="w-3 h-3 text-muted-foreground" />
              <Badge variant="secondary" className="text-xs px-1.5 py-0">
                {nextReservation.timeslot.split('-')[0]}
              </Badge>
            </div>
          </div>
        )}

        {/* Setup completion display */}
        {completedSetup && (
          <div className="mb-3 p-2 rounded-md bg-[hsl(var(--status-active)/0.1)] border border-[hsl(var(--status-active)/0.3)]">
            <div className="flex items-center gap-2">
              <CheckCircle className="w-4 h-4 text-[hsl(var(--status-active))]" />
              <div>
                <span className="text-sm font-medium text-[hsl(var(--status-active))]">Set Up</span>
                <span className="text-xs text-muted-foreground ml-2">by {completedSetup.completedBy}</span>
              </div>
            </div>
          </div>
        )}

        {pod.notes && (
          <p className="text-sm text-muted-foreground line-clamp-2 mb-3">
            {pod.notes}
          </p>
        )}

        <div className="flex items-center justify-between text-xs text-muted-foreground mt-auto pt-3 gap-2">
          <span className="truncate">Updated {updatedAgo}{pod.updated_by ? ` by ${pod.updated_by}` : ''}</span>
        </div>
      </CardContent>
    </Card>
  );
}

function areEqual(prev: PodCardProps, next: PodCardProps): boolean {
  if (prev.pod !== next.pod) return false;
  if (prev.operatorMode !== next.operatorMode) return false;

  const a = prev.setupRequests ?? [];
  const b = next.setupRequests ?? [];
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].status !== b[i].status) return false;
  }

  const r1 = prev.nextReservation, r2 = next.nextReservation;
  if (!!r1 !== !!r2) return false;
  if (r1 && r2 && (r1.guestName !== r2.guestName || r1.film !== r2.film || r1.timeslot !== r2.timeslot)) return false;

  const c1 = prev.completedSetup, c2 = next.completedSetup;
  if (!!c1 !== !!c2) return false;
  if (c1 && c2 && (c1.completedBy !== c2.completedBy || c1.completedAt !== c2.completedAt)) return false;

  // onClick intentionally ignored — pod ref is stable when unchanged so captured closures remain valid.
  return true;
}

export const PodCard = memo(PodCardImpl, areEqual);
