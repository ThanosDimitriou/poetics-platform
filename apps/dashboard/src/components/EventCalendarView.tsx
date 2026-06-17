import { useMemo, useState } from 'react';
import {
  format,
  startOfMonth,
  endOfMonth,
  startOfWeek,
  endOfWeek,
  eachDayOfInterval,
  isSameMonth,
  isSameDay,
  addMonths,
  subMonths,
  isToday,
} from 'date-fns';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { TimeslotEvent, getComputedStatus } from '@/hooks/useEvents';
import { cn } from '@/lib/utils';

interface EventCalendarViewProps {
  events: TimeslotEvent[];
  onEventClick: (event: TimeslotEvent) => void;
  onViewInTimeslots: (eventId: string) => void;
}

export function EventCalendarView({ events, onEventClick, onViewInTimeslots }: EventCalendarViewProps) {
  const [currentMonth, setCurrentMonth] = useState(new Date());

  const days = useMemo(() => {
    const monthStart = startOfMonth(currentMonth);
    const monthEnd = endOfMonth(currentMonth);
    const calStart = startOfWeek(monthStart);
    const calEnd = endOfWeek(monthEnd);
    return eachDayOfInterval({ start: calStart, end: calEnd });
  }, [currentMonth]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, TimeslotEvent[]>();
    events.forEach((event) => {
      const key = event.event_date;
      const existing = map.get(key) || [];
      map.set(key, [...existing, event]);
    });
    return map;
  }, [events]);

  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const getStatusColor = (status: string) => {
    switch (status) {
      case 'active':
        return 'bg-primary text-primary-foreground';
      case 'upcoming':
        return 'border border-primary text-foreground';
      case 'completed':
        return 'bg-muted text-muted-foreground';
      case 'archived':
        return 'bg-muted text-muted-foreground opacity-50';
      default:
        return 'bg-muted text-muted-foreground';
    }
  };

  return (
    <div className="border rounded-lg overflow-hidden">
      {/* Month navigation */}
      <div className="flex items-center justify-between px-4 py-3 bg-muted/30 border-b">
        <Button variant="ghost" size="sm" onClick={() => setCurrentMonth(subMonths(currentMonth, 1))}>
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <h3 className="text-sm font-semibold text-foreground">
          {format(currentMonth, 'MMMM yyyy')}
        </h3>
        <Button variant="ghost" size="sm" onClick={() => setCurrentMonth(addMonths(currentMonth, 1))}>
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      {/* Weekday headers */}
      <div className="grid grid-cols-7 border-b">
        {weekDays.map((day) => (
          <div key={day} className="px-2 py-2 text-center text-xs font-medium text-muted-foreground">
            {day}
          </div>
        ))}
      </div>

      {/* Day cells */}
      <div className="grid grid-cols-7">
        {days.map((day, idx) => {
          const dateKey = format(day, 'yyyy-MM-dd');
          const dayEvents = eventsByDate.get(dateKey) || [];
          const inMonth = isSameMonth(day, currentMonth);

          return (
            <div
              key={idx}
              className={cn(
                'min-h-[80px] p-1.5 border-b border-r text-xs',
                !inMonth && 'bg-muted/20 text-muted-foreground/40',
                isToday(day) && 'bg-accent/30',
              )}
            >
              <div className={cn(
                'text-right mb-1 font-medium',
                isToday(day) && 'text-primary font-bold',
                !inMonth && 'text-muted-foreground/40',
              )}>
                {format(day, 'd')}
              </div>
              <div className="space-y-0.5">
                {dayEvents.slice(0, 3).map((event) => {
                  const status = getComputedStatus(event);
                  return (
                    <button
                      key={event.id}
                      onClick={() => onEventClick(event)}
                      className={cn(
                        'w-full text-left px-1.5 py-0.5 rounded-sm text-[10px] leading-tight truncate cursor-pointer hover:opacity-80 transition-opacity',
                        getStatusColor(status),
                      )}
                      title={`${event.name} (${event.start_time}–${event.end_time})`}
                    >
                      {event.name}
                    </button>
                  );
                })}
                {dayEvents.length > 3 && (
                  <div className="text-[10px] text-muted-foreground px-1">
                    +{dayEvents.length - 3} more
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
