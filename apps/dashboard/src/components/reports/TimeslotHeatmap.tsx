import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Clock } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';

interface TimeslotPopularity {
  timeslot: string;
  count: number;
}

interface TimeslotHeatmapProps {
  data: TimeslotPopularity[];
  maxCount: number;
}

export function TimeslotHeatmap({ data, maxCount }: TimeslotHeatmapProps) {
  if (data.length === 0) return null;

  const getIntensity = (count: number) => {
    if (maxCount === 0) return 0;
    return count / maxCount;
  };

  return (
    <Card className="bg-secondary/50">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
          <Clock className="h-4 w-4" />
          Peak Timeslots (across all events)
        </CardTitle>
      </CardHeader>
      <CardContent>
        <TooltipProvider>
          <div className="flex flex-wrap gap-1">
            {data.map(slot => {
              const intensity = getIntensity(slot.count);
              return (
                <Tooltip key={slot.timeslot}>
                  <TooltipTrigger asChild>
                    <div
                      className="rounded px-1.5 py-1 text-[10px] sm:text-xs font-mono cursor-default transition-colors border"
                      style={{
                        backgroundColor: intensity > 0
                          ? `hsl(var(--primary) / ${0.1 + intensity * 0.7})`
                          : 'hsl(var(--muted) / 0.5)',
                        borderColor: intensity > 0.5
                          ? 'hsl(var(--primary) / 0.4)'
                          : 'hsl(var(--border))',
                        color: intensity > 0.6
                          ? 'hsl(var(--primary-foreground))'
                          : 'hsl(var(--foreground))',
                      }}
                    >
                      {slot.timeslot}
                    </div>
                  </TooltipTrigger>
                  <TooltipContent>
                    <p>{slot.timeslot}: {slot.count} booking{slot.count !== 1 ? 's' : ''}</p>
                  </TooltipContent>
                </Tooltip>
              );
            })}
          </div>
        </TooltipProvider>
        <div className="flex items-center gap-2 mt-4 text-xs text-muted-foreground">
          <span>Less</span>
          <div className="flex gap-0.5">
            {[0, 0.25, 0.5, 0.75, 1].map(level => (
              <div
                key={level}
                className="w-4 h-4 rounded border"
                style={{
                  backgroundColor: level > 0
                    ? `hsl(var(--primary) / ${0.1 + level * 0.7})`
                    : 'hsl(var(--muted) / 0.5)',
                  borderColor: 'hsl(var(--border))',
                }}
              />
            ))}
          </div>
          <span>More</span>
        </div>
      </CardContent>
    </Card>
  );
}
