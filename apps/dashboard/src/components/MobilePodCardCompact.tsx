import { Pod } from '@/types/pod';
import { PodDeviceBadge } from './PodDeviceBadge';
import { Card, CardContent } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { ChevronRight } from 'lucide-react';
import { usePodPlayback } from '@/hooks/usePodPlayback';
import { usePodDevice } from '@/hooks/usePodDevices';

interface MobilePodCardCompactProps {
  pod: Pod;
  onClick: () => void;
}

export function MobilePodCardCompact({ pod, onClick }: MobilePodCardCompactProps) {
  const playback = usePodPlayback(pod);
  const device = usePodDevice(pod.id);

  return (
    <Card 
      className={cn(
        "cursor-pointer border-border bg-card",
        "transition-all duration-200 active:scale-[0.98]"
      )}
      onClick={onClick}
    >
      <CardContent className="p-3 flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-sm font-medium text-foreground truncate">
              {pod.name}
            </h3>
            <PodDeviceBadge info={device} showBattery={false} />
          </div>
          {playback?.isActive && playback.experienceName && (
            <p className="text-xs text-muted-foreground truncate mt-0.5">
              {playback.phase === 'launching' ? 'Launching… ' : ''}{playback.experienceName}
              {!playback.verified && playback.phase !== 'launching' && (
                <span className="text-[hsl(var(--launch-pending))]"> · unverified</span>
              )}
            </p>
          )}
        </div>
        <ChevronRight className="w-4 h-4 text-muted-foreground flex-shrink-0" />
      </CardContent>
    </Card>
  );
}
