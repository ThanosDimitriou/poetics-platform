import { useState, useEffect } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Timer, User, Monitor } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ActiveViewerCardProps {
  guestName: string;
  podName: string;
  experience: string;
  startedAt: string; // ISO timestamp (completed_at)
  timeslotEnd: string | null; // "HH:MM" or null if unknown
  completedBy: string;
}

function parseTimeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function formatElapsed(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remainMins = mins % 60;
    return `${hrs}h ${remainMins.toString().padStart(2, '0')}m`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function getTimeslotRemainingSeconds(timeslotEnd: string): number {
  const now = new Date();
  const endMinutes = parseTimeToMinutes(timeslotEnd);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const nowSeconds = now.getSeconds();
  const diffSeconds = (endMinutes - nowMinutes) * 60 - nowSeconds;
  return diffSeconds;
}

export function ActiveViewerCard({
  guestName,
  podName,
  experience,
  startedAt,
  timeslotEnd,
  completedBy,
}: ActiveViewerCardProps) {
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);

  useEffect(() => {
    const update = () => {
      const started = new Date(startedAt).getTime();
      const now = Date.now();
      setElapsedSeconds(Math.floor((now - started) / 1000));

      if (timeslotEnd) {
        setRemainingSeconds(getTimeslotRemainingSeconds(timeslotEnd));
      }
    };

    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [startedAt, timeslotEnd]);

  const isOvertime = remainingSeconds !== null && remainingSeconds <= 0;
  const isWarning = remainingSeconds !== null && remainingSeconds > 0 && remainingSeconds <= 300; // 5 min warning

  return (
    <Card
      className={cn(
        "border transition-colors",
        isOvertime
          ? "border-destructive bg-destructive/5 animate-pulse"
          : isWarning
          ? "border-[hsl(var(--launch-pending))] bg-[hsl(var(--launch-pending)/0.05)]"
          : "border-[hsl(var(--status-active)/0.4)] bg-[hsl(var(--status-active)/0.05)]"
      )}
    >
      <CardContent className="p-3">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-2">
            <User className="w-3.5 h-3.5 text-foreground" />
            <span className="font-medium text-foreground text-sm">{guestName}</span>
          </div>
          <Badge
            variant="outline"
            className={cn(
              "font-mono text-xs tabular-nums",
              isOvertime
                ? "border-destructive text-destructive"
                : isWarning
                ? "border-[hsl(var(--launch-pending))] text-[hsl(var(--launch-pending))]"
                : "border-[hsl(var(--status-active))] text-[hsl(var(--status-active))]"
            )}
          >
            <Timer className="w-3 h-3 mr-1" />
            {formatElapsed(elapsedSeconds)}
          </Badge>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Badge variant="outline" className="text-xs">
            <Monitor className="w-3 h-3 mr-1" />
            {podName}
          </Badge>
          {experience && (
            <span className="text-xs text-muted-foreground">{experience}</span>
          )}
        </div>

        {timeslotEnd && (
          <div className="mt-1.5 flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              Slot ends {timeslotEnd}
            </span>
            {isOvertime && (
              <Badge variant="destructive" className="text-[10px] px-1.5 py-0">
                OVERTIME
              </Badge>
            )}
            {isWarning && (
              <Badge className="bg-[hsl(var(--launch-pending))] text-background text-[10px] px-1.5 py-0">
                {Math.ceil(remainingSeconds! / 60)}m left
              </Badge>
            )}
          </div>
        )}

        <div className="text-[10px] text-muted-foreground mt-1">
          Set up by {completedBy}
        </div>
      </CardContent>
    </Card>
  );
}
