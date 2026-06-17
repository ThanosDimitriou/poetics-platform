import { cn } from '@/lib/utils';
import { Timer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { CountdownState } from '@/hooks/usePodCountdown';

interface PodCountdownBadgeProps {
  countdown: CountdownState;
  variant?: 'badge' | 'inline' | 'full';
}

export function PodCountdownBadge({ countdown, variant = 'badge' }: PodCountdownBadgeProps) {
  const { isIntro, isOvertime, isWarning, formattedRemaining, progress } = countdown;
  const shouldPulse = isIntro || isWarning || isOvertime;
  const timerTone = isOvertime ? 'destructive' : isIntro || isWarning ? 'intro' : 'default';

  if (variant === 'full') {
    return (
      <div className="space-y-1">
        <Progress
          value={progress}
          className={cn(
            "h-1.5",
            timerTone === 'destructive' ? "[&>div]:bg-destructive" : timerTone === 'intro' ? "[&>div]:bg-[hsl(var(--launch-pending))]" : "[&>div]:bg-primary"
          )}
        />
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1">
            <Timer className={cn(
              "w-3 h-3",
              timerTone === 'destructive' ? "text-destructive" : timerTone === 'intro' ? "text-[hsl(var(--launch-pending))]" : "text-primary"
            )} />
            <span className={cn(
              "text-[10px] font-mono tabular-nums font-medium",
              timerTone === 'destructive' ? "text-destructive" : timerTone === 'intro' ? "text-[hsl(var(--launch-pending))]" : "text-primary",
              shouldPulse && "animate-pulse"
            )}>
              {formattedRemaining}
            </span>
          </div>
          {isIntro && !isOvertime && (
            <Badge variant="outline" className="text-[9px] px-1 py-0 border-[hsl(var(--launch-pending))] text-[hsl(var(--launch-pending))]">INTRO</Badge>
          )}
          {isOvertime && (
            <Badge variant="destructive" className="text-[9px] px-1 py-0">OT</Badge>
          )}
        </div>
      </div>
    );
  }

  if (variant === 'inline') {
    return (
      <span className={cn(
        "inline-flex items-center gap-0.5 text-[10px] font-mono tabular-nums font-medium",
        timerTone === 'destructive' ? "text-destructive" : timerTone === 'intro' ? "text-[hsl(var(--launch-pending))]" : isWarning ? "text-[hsl(var(--launch-pending))]" : "text-white/90",
        shouldPulse && "animate-pulse"
      )}>
        <Timer className="w-2.5 h-2.5" />
        {isIntro && <span className="uppercase tracking-wider font-sans">Intro</span>}
        {formattedRemaining}
      </span>
    );
  }

  return (
    <Badge
      variant="outline"
      className={cn(
        "font-mono text-[10px] tabular-nums px-1.5 py-0",
        isOvertime
          ? "border-destructive text-destructive bg-destructive/10"
          : isIntro || isWarning
          ? "border-[hsl(var(--launch-pending))] text-[hsl(var(--launch-pending))] bg-[hsl(var(--launch-pending)/0.1)]"
          : "border-primary text-primary bg-primary/10",
        shouldPulse && "animate-pulse"
      )}
    >
      <Timer className="w-2.5 h-2.5 mr-0.5" />
      {isIntro && <span className="mr-1 uppercase tracking-wider font-sans">Intro</span>}
      {formattedRemaining}
    </Badge>
  );
}
