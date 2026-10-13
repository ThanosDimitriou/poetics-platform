import { useState } from 'react';
import { format, isAfter, isBefore, startOfDay, endOfDay } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { Calendar } from '@/components/ui/calendar';
import {
  Plus,
  ChevronDown,
  
  MoreHorizontal,
  CalendarDays,
  CalendarRange,
  CalendarIcon,
  Copy,
  Trash2,
  Edit,
  Eye,
  Search,
  Loader2,
  X,
  List,
  LayoutGrid,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';

import { useEvents, TimeslotEvent, EventSeries, CreateEventInput, CreateSeriesInput, getComputedStatus } from '@/hooks/useEvents';
import { useExperiences } from '@/hooks/useExperiences';
import { usePods } from '@/hooks/usePods';
import { useEventPods } from '@/hooks/useEventPods';
import { useEventExperiences } from '@/hooks/useEventExperiences';
import { EventConfigDialog } from './EventConfigDialog';
import { MultiDayEventDialog } from './MultiDayEventDialog';
import { SeriesTimeZoneDialog } from './SeriesTimeZoneDialog';
import { EventCalendarView } from './EventCalendarView';
import { cn } from '@/lib/utils';

interface EventsManagerProps {
  onViewInTimeslots?: (eventId: string) => void;
}

export function EventsManager({ onViewInTimeslots }: EventsManagerProps) {
  const {
    events,
    series,
    standalone,
    loading,
    createEvent,
    updateEvent,
    deleteEvent,
    cloneEvent,
    createEventSeries,
    updateSeriesTimeZone,
    renameEventSeries,
    setActiveEvent,
  } = useEvents();

  const { pods } = usePods();
  const { activeExperiences: experiences } = useExperiences();

  const [viewMode, setViewMode] = useState<'list' | 'calendar'>('list');
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [sortAsc, setSortAsc] = useState(false);
  const [dateFrom, setDateFrom] = useState<Date | undefined>(undefined);
  const [dateTo, setDateTo] = useState<Date | undefined>(undefined);
  
  const [showEventDialog, setShowEventDialog] = useState(false);
  const [showMultiDayDialog, setShowMultiDayDialog] = useState(false);
  const [editingEvent, setEditingEvent] = useState<TimeslotEvent | null>(null);
  const [editingZoneSeries, setEditingZoneSeries] = useState<EventSeries | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState<{ type: 'event' | 'series'; id: string; name: string } | null>(null);
  const [renamingSeries, setRenamingSeries] = useState<{ id: string; name: string } | null>(null);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  const { assignedPodIds, setEventPods } = useEventPods(editingEvent?.id);
  const { assignedExperienceIds, setEventExperiences } = useEventExperiences(editingEvent?.id);

  const hasActiveFilters = statusFilter !== 'all' || !!dateFrom || !!dateTo;

  const matchesFilters = (event: TimeslotEvent) => {
    const matchesSearch = event.name.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesStatus = statusFilter === 'all' || getComputedStatus(event) === statusFilter;
    const eventDate = new Date(event.event_date);
    const matchesDateFrom = !dateFrom || !isBefore(eventDate, startOfDay(dateFrom));
    const matchesDateTo = !dateTo || !isAfter(eventDate, endOfDay(dateTo));
    return matchesSearch && matchesStatus && matchesDateFrom && matchesDateTo;
  };

  const clearFilters = () => {
    setStatusFilter('all');
    setDateFrom(undefined);
    setDateTo(undefined);
  };


  const getStatusBadge = (status: string) => {
    switch (status) {
      case 'active':
        return <Badge className="bg-primary text-primary-foreground">Active</Badge>;
      case 'completed':
        return <Badge variant="secondary">Completed</Badge>;
      case 'upcoming':
        return <Badge variant="outline">Upcoming</Badge>;
      case 'archived':
        return <Badge variant="secondary" className="opacity-50">Archived</Badge>;
      default:
        return null;
    }
  };

  const handleCreateEvent = () => {
    setEditingEvent(null);
    setShowEventDialog(true);
  };

  const handleEditEvent = (event: TimeslotEvent) => {
    setEditingEvent(event);
    setShowEventDialog(true);
  };

  const handleSaveEvent = async (input: CreateEventInput, selectedPodIds: string[], selectedExperienceIds: string[]) => {
    if (editingEvent) {
      await updateEvent(editingEvent.id, input);
      await setEventPods(editingEvent.id, selectedPodIds);
      await setEventExperiences(editingEvent.id, selectedExperienceIds);
    } else {
      const newEvent = await createEvent(input);
      if (newEvent) {
        if (selectedPodIds.length > 0) await setEventPods(newEvent.id, selectedPodIds);
        await setEventExperiences(newEvent.id, selectedExperienceIds);
      }
    }
  };

  const handleUpdateEvent = async (id: string, updates: Partial<CreateEventInput & { status: string }>, selectedPodIds: string[], selectedExperienceIds: string[]) => {
    await updateEvent(id, updates);
    await setEventPods(id, selectedPodIds);
    await setEventExperiences(id, selectedExperienceIds);
  };

  const handleSaveMultiDay = async (input: CreateSeriesInput, selectedPodIds: string[], selectedExperienceIds: string[]) => {
    const createdEvents = await createEventSeries(input);
    if (createdEvents) {
      if (selectedPodIds.length > 0) {
        for (const event of createdEvents) {
          await setEventPods(event.id, selectedPodIds);
        }
      }
      for (const event of createdEvents) {
        await setEventExperiences(event.id, selectedExperienceIds);
      }
    }
  };

  const handleCloneEvent = async (event: TimeslotEvent) => {
    const newDate = format(new Date(), 'yyyy-MM-dd');
    await cloneEvent(event.id, newDate, `${event.name} (Copy)`);
  };

  const handleDeleteEvent = async (id: string) => {
    await deleteEvent(id);
    setDeleteConfirm(null);
  };

  const handleDeleteSeries = async (seriesId: string) => {
    // Delete all events in the series
    const seriesEvents = events.filter(e => e.series_id === seriesId);
    for (const event of seriesEvents) {
      await deleteEvent(event.id);
    }
    setDeleteConfirm(null);
  };

  const handleRenameSeries = (s: EventSeries) => {
    setRenamingSeries({ id: s.id, name: s.name });
    setRenameValue(s.name);
  };

  const handleSaveRename = async () => {
    if (!renamingSeries || !renameValue.trim()) return;
    setRenaming(true);
    await renameEventSeries(renamingSeries.id, renameValue.trim());
    setRenaming(false);
    setRenamingSeries(null);
  };

  const handleViewInTimeslots = async (eventId: string) => {
    await setActiveEvent(eventId);
    onViewInTimeslots?.(eventId);
  };

  // Build a single flat list of all events, sorted by date descending
  const allFilteredEvents = events
    .filter(matchesFilters)
    .sort((a, b) => {
      const diff = new Date(a.event_date).getTime() - new Date(b.event_date).getTime();
      return sortAsc ? diff : -diff;
    });

  // Build a map of series info for badge display
  const seriesInfoMap = new Map<string, { name: string; count: number }>();
  for (const s of series) {
    seriesInfoMap.set(s.id, { name: s.name, count: s.events.length });
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Events</h1>
          <p className="text-sm text-muted-foreground">
            Manage your event schedule and configurations
          </p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex items-center border rounded-md overflow-hidden">
            <Button
              variant={viewMode === 'list' ? 'default' : 'ghost'}
              size="sm"
              className="rounded-none"
              onClick={() => setViewMode('list')}
            >
              <List className="h-4 w-4" />
            </Button>
            <Button
              variant={viewMode === 'calendar' ? 'default' : 'ghost'}
              size="sm"
              className="rounded-none"
              onClick={() => setViewMode('calendar')}
            >
              <LayoutGrid className="h-4 w-4" />
            </Button>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button>
                <Plus className="h-4 w-4 mr-2" />
                New Event
                <ChevronDown className="h-4 w-4 ml-2" />
              </Button>
            </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={handleCreateEvent}>
              <CalendarDays className="h-4 w-4 mr-2" />
              Single Day Event
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => setShowMultiDayDialog(true)}>
              <CalendarRange className="h-4 w-4 mr-2" />
              Multi-Day Event
            </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="space-y-3">
        <div className="relative w-full max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            placeholder="Search events..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="pl-9"
          />
        </div>

        <div className="flex flex-wrap items-end gap-2">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger className="w-[130px] bg-card border-border">
              <SelectValue placeholder="Status" />
            </SelectTrigger>
            <SelectContent className="bg-popover border-border">
              <SelectItem value="all">All Statuses</SelectItem>
              <SelectItem value="upcoming">Upcoming</SelectItem>
              <SelectItem value="active">Active</SelectItem>
              <SelectItem value="completed">Completed</SelectItem>
              <SelectItem value="archived">Archived</SelectItem>
            </SelectContent>
          </Select>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className={cn("w-[120px] justify-start text-left font-normal", !dateFrom && "text-muted-foreground")}>
                <CalendarIcon className="mr-2 h-4 w-4" />
                {dateFrom ? format(dateFrom, 'MMM d') : 'From'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar mode="single" selected={dateFrom} onSelect={setDateFrom} initialFocus className="p-3 pointer-events-auto" />
            </PopoverContent>
          </Popover>

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="outline" className={cn("w-[120px] justify-start text-left font-normal", !dateTo && "text-muted-foreground")}>
                <CalendarIcon className="mr-2 h-4 w-4" />
                {dateTo ? format(dateTo, 'MMM d') : 'To'}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar mode="single" selected={dateTo} onSelect={setDateTo} initialFocus className="p-3 pointer-events-auto" />
            </PopoverContent>
          </Popover>

          {hasActiveFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters} className="text-muted-foreground hover:text-foreground">
              <X className="h-4 w-4 mr-1" />
              Clear
            </Button>
          )}
        </div>
      </div>

      {/* Events List / Calendar */}
      {events.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-16 text-center border rounded-lg bg-muted/30">
          <CalendarDays className="w-12 h-12 text-muted-foreground mb-4" />
          <h3 className="text-lg font-medium text-foreground mb-2">No events yet</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Create your first event to start managing timeslots
          </p>
          <Button onClick={handleCreateEvent}>
            <Plus className="h-4 w-4 mr-2" />
            Create Event
          </Button>
        </div>
      ) : viewMode === 'calendar' ? (
        <EventCalendarView
          events={events.filter(matchesFilters)}
          onEventClick={handleEditEvent}
          onViewInTimeslots={handleViewInTimeslots}
        />
      ) : (
        <div className="border rounded-lg overflow-x-auto">
          <Table className="min-w-[700px]">
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead className="w-[40px]"></TableHead>
                <TableHead>Event</TableHead>
                <TableHead>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-auto p-0 font-medium hover:bg-transparent"
                    onClick={() => setSortAsc((v) => !v)}
                  >
                    Date
                    {sortAsc ? (
                      <ArrowUp className="w-3.5 h-3.5 ml-1" />
                    ) : (
                      <ArrowDown className="w-3.5 h-3.5 ml-1" />
                    )}
                  </Button>
                </TableHead>
                <TableHead>Time</TableHead>
                <TableHead>Slots</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-[60px]"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {allFilteredEvents.map((event) => {
                const seriesInfo = event.series_id ? seriesInfoMap.get(event.series_id) : null;
                return (
                  <TableRow key={event.id}>
                    <TableCell></TableCell>
                    <TableCell>
                      <div className="flex items-center gap-2">
                        <CalendarDays className="h-4 w-4 text-muted-foreground" />
                        <span className="font-medium">{event.name}</span>
                        {seriesInfo && (
                          <Badge variant="outline" className="text-xs">
                            {seriesInfo.count} days
                          </Badge>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>{format(new Date(event.event_date), 'EEE, MMM d, yyyy')}</TableCell>
                    <TableCell>
                      <div>{event.start_time} - {event.end_time}</div>
                      <div className="text-xs text-muted-foreground">
                        {event.time_zone || 'Zone unconfigured · public booking disabled'}
                      </div>
                    </TableCell>
                    <TableCell>{event.slot_duration_minutes}min</TableCell>
                    <TableCell>{getStatusBadge(getComputedStatus(event))}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
                            <MoreHorizontal className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => handleViewInTimeslots(event.id)}>
                            <Eye className="h-4 w-4 mr-2" />
                            View in Timeslots
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={() => handleEditEvent(event)}>
                            <Edit className="h-4 w-4 mr-2" />
                            Edit
                          </DropdownMenuItem>
                          {event.series_id && (
                            <DropdownMenuItem onClick={() => setEditingZoneSeries(series.find(item => item.id === event.series_id) ?? null)}>
                              Set Series Time Zone
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={() => handleCloneEvent(event)}>
                            <Copy className="h-4 w-4 mr-2" />
                            Clone
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-destructive"
                            onClick={() => setDeleteConfirm({ type: 'event', id: event.id, name: event.name })}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Create/Edit Event Dialog */}
      <EventConfigDialog
        open={showEventDialog}
        onOpenChange={setShowEventDialog}
        event={editingEvent}
        onSave={handleSaveEvent}
        onUpdate={handleUpdateEvent}
        onDelete={deleteEvent}
        onClone={async (id, newDate, newName) => { await cloneEvent(id, newDate, newName); }}
        mode={editingEvent ? 'edit' : 'create'}
        pods={pods}
        assignedPodIds={assignedPodIds}
        experiences={experiences}
        assignedExperienceIds={assignedExperienceIds}
      />

      {/* Multi-Day Event Dialog */}
      <SeriesTimeZoneDialog series={editingZoneSeries} onClose={() => setEditingZoneSeries(null)} onSave={updateSeriesTimeZone} />
      <MultiDayEventDialog
        open={showMultiDayDialog}
        onOpenChange={setShowMultiDayDialog}
        onSave={handleSaveMultiDay}
        pods={pods}
        experiences={experiences}
      />

      {/* Delete Confirmation Dialog */}
      <AlertDialog open={!!deleteConfirm} onOpenChange={(open) => !open && setDeleteConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Delete {deleteConfirm?.type === 'series' ? 'Series' : 'Event'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteConfirm?.type === 'series' 
                ? `This will permanently delete "${deleteConfirm.name}" and all its events. This action cannot be undone.`
                : `This will permanently delete "${deleteConfirm?.name}". This action cannot be undone.`
              }
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                if (deleteConfirm?.type === 'series') {
                  handleDeleteSeries(deleteConfirm.id);
                } else if (deleteConfirm) {
                  handleDeleteEvent(deleteConfirm.id);
                }
              }}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Rename Series Dialog */}
      <AlertDialog open={!!renamingSeries} onOpenChange={(open) => !open && setRenamingSeries(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Rename Series</AlertDialogTitle>
            <AlertDialogDescription>
              This will update the series name and all individual event names.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <Input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder="Series name"
              className="bg-card border-border"
              onKeyDown={(e) => e.key === 'Enter' && handleSaveRename()}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleSaveRename}
              disabled={renaming || !renameValue.trim()}
            >
              {renaming ? 'Saving...' : 'Save'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
