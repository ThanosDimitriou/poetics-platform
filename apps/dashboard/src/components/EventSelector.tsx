import { useState, useMemo } from 'react';
import { format, isSameDay, isToday } from 'date-fns';
import { Calendar } from '@/components/ui/calendar';
import { Button } from '@/components/ui/button';
import { getComputedStatus } from '@/hooks/useEvents';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CalendarDays, ChevronDown, Check, List } from 'lucide-react';
import { TimeslotEvent, EventSeries } from '@/hooks/useEvents';
import { cn } from '@/lib/utils';

interface EventSelectorProps {
  events: TimeslotEvent[];
  activeEvent: TimeslotEvent | null;
  eventDates: Date[];
  series: EventSeries[];
  standalone: TimeslotEvent[];
  onSelectEvent: (eventId: string) => void;
  loading?: boolean;
  onManageEvents?: () => void;
}

const statusConfig: Record<string, { label: string; variant: 'default' | 'secondary' | 'outline' }> = {
  active: { label: 'Active', variant: 'default' },
  completed: { label: 'Done', variant: 'secondary' },
  upcoming: { label: 'Upcoming', variant: 'outline' },
};

function StatusBadge({ status }: { status: string }) {
  const config = statusConfig[status];
  if (!config) return null;
  return (
    <Badge
      variant={config.variant}
      className={cn(
        "text-[10px] px-1.5 py-0 shrink-0",
        status === 'active' && "bg-primary text-primary-foreground"
      )}
    >
      {config.label}
    </Badge>
  );
}

function formatEventDate(dateStr: string) {
  const date = new Date(dateStr);
  if (isToday(date)) return 'Today';
  return format(date, 'EEE, MMM d');
}

export function EventSelector({
  events,
  activeEvent,
  eventDates,
  series,
  standalone,
  onSelectEvent,
  loading,
}: EventSelectorProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'list' | 'calendar'>('list');

  const handleSelect = (eventId: string) => {
    onSelectEvent(eventId);
    setOpen(false);
  };

  // For calendar: find event on a given date
  const handleCalendarSelect = (date: Date | undefined) => {
    if (!date) return;
    const match = events.find((e) => isSameDay(new Date(e.event_date), date));
    if (match) {
      handleSelect(match.id);
    }
  };

  // Smart label for trigger button
  const triggerLabel = useMemo(() => {
    if (!activeEvent) return null;
    const inSeries = activeEvent.series_id
      ? series.find((s) => s.id === activeEvent.series_id)
      : null;
    if (inSeries) {
      const dayIdx = inSeries.events.findIndex((e) => e.id === activeEvent.id);
      return {
        primary: inSeries.name,
        secondary: `Day ${dayIdx + 1} · ${formatEventDate(activeEvent.event_date)}`,
      };
    }
    return {
      primary: activeEvent.name,
      secondary: formatEventDate(activeEvent.event_date),
    };
  }, [activeEvent, series]);

  return (
    <div className="flex items-center justify-between gap-4 flex-wrap w-full">
      <div>
        <h1 className="text-2xl font-semibold text-foreground">Timeslots</h1>
        {!activeEvent && (
          <p className="text-sm text-muted-foreground">Select an event to manage timeslots</p>
        )}
      </div>

      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            disabled={loading}
            className="w-[260px] justify-between bg-background border-border h-auto py-1.5"
          >
            {triggerLabel ? (
              <div className="flex flex-col items-start text-left min-w-0">
                <span className="text-sm font-medium truncate w-full">{triggerLabel.primary}</span>
                <span className="text-[11px] text-muted-foreground truncate w-full">{triggerLabel.secondary}</span>
              </div>
            ) : (
              <span className="text-muted-foreground text-sm">Select event…</span>
            )}
            <ChevronDown className="h-4 w-4 shrink-0 opacity-50 ml-2" />
          </Button>
        </PopoverTrigger>

        <PopoverContent className="w-[320px] p-0" align="end">
          <Tabs value={tab} onValueChange={(v) => setTab(v as 'list' | 'calendar')}>
            <div className="flex items-center border-b px-1">
              <TabsList className="h-9 bg-transparent gap-1">
                <TabsTrigger value="list" className="text-xs gap-1 data-[state=active]:bg-muted px-2.5 py-1">
                  <List className="h-3.5 w-3.5" />
                  Events
                </TabsTrigger>
                <TabsTrigger value="calendar" className="text-xs gap-1 data-[state=active]:bg-muted px-2.5 py-1">
                  <CalendarDays className="h-3.5 w-3.5" />
                  Calendar
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="list" className="m-0">
              <Command>
                <CommandInput placeholder="Search events…" className="h-9" />
                <CommandList className="max-h-[300px]">
                  <CommandEmpty>No events found.</CommandEmpty>

                  <CommandGroup>
                    {[...events]
                      .sort((a, b) => new Date(b.event_date).getTime() - new Date(a.event_date).getTime())
                      .map((event) => {
                        const computedStatus = getComputedStatus(event);
                        const isSelected = activeEvent?.id === event.id;
                        const seriesInfo = event.series_id
                          ? series.find((s) => s.id === event.series_id)
                          : null;
                        return (
                          <CommandItem
                            key={event.id}
                            value={`${event.name} ${event.event_date} ${seriesInfo?.name ?? ''}`}
                            onSelect={() => handleSelect(event.id)}
                            className="flex items-center gap-2"
                          >
                            <Check className={cn("h-4 w-4 shrink-0", isSelected ? "opacity-100 text-primary" : "opacity-0")} />
                            <span className="font-medium truncate max-w-[140px]">{event.name}</span>
                            <span className="text-muted-foreground text-xs ml-auto mr-1">
                              {formatEventDate(event.event_date)}
                            </span>
                            <StatusBadge status={computedStatus} />
                          </CommandItem>
                        );
                      })}
                  </CommandGroup>
                </CommandList>
              </Command>
            </TabsContent>

            <TabsContent value="calendar" className="m-0">
              <Calendar
                mode="single"
                selected={activeEvent ? new Date(activeEvent.event_date) : undefined}
                onSelect={handleCalendarSelect}
                modifiers={{ hasEvent: eventDates }}
                modifiersClassNames={{ hasEvent: 'bg-primary/20 font-bold' }}
                className="rounded-none border-0"
              />
              <div className="p-2 border-t text-xs text-muted-foreground text-center">
                Highlighted dates have events
              </div>
            </TabsContent>
          </Tabs>
        </PopoverContent>
      </Popover>
    </div>
  );
}
