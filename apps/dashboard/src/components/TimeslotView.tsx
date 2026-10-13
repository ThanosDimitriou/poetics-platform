import { useState, useMemo, useCallback } from 'react';
import { format } from 'date-fns';
import { Pod } from '@/types/pod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle } from
'@/components/ui/alert-dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue } from
'@/components/ui/select';
import { EventSelector } from './EventSelector';
import { TimelineView } from './TimelineView';
import { SessionSummary } from './SessionSummary';
import { Settings2, Plus, Loader2, BarChart3, ExternalLink, Clock, Lock, LockOpen, Link2, Check, Users } from 'lucide-react';
import { QrPosterGenerator } from './QrPosterGenerator';
import { EmptyState } from './EmptyState';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { schedulingErrorMessage } from '@/lib/schedulingErrors';
import { useExperiences } from '@/hooks/useExperiences';
import { useOrganizationId } from '@/hooks/useOrganization';
import { useTimeslots } from '@/hooks/useTimeslots';
import { useEvents, getComputedStatus } from '@/hooks/useEvents';
import { useEventPods } from '@/hooks/useEventPods';
import { useEventExperiences } from '@/hooks/useEventExperiences';

interface TimeslotViewProps {
  pods: Pod[];
  operatorMode: 'central' | 'station';
  canEdit?: boolean;
  onRequestSetup?: (podId: string, guestName: string, film: string) => void;
  onLaunch?: (podId: string, guestName: string, film: string) => void;
  onManageEvents?: () => void;
}


export function TimeslotView({ pods, operatorMode, canEdit = operatorMode === 'central', onRequestSetup, onLaunch, onManageEvents: manageEvents }: TimeslotViewProps) {
  const isCentralMode = canEdit && operatorMode === 'central';
  const onManageEvents = isCentralMode ? manageEvents : undefined;
  const { activeExperiences: experiences } = useExperiences();
  const organizationId = useOrganizationId();
  const {
    events,
    activeEvent: sharedActiveEvent,
    eventDates,
    series,
    standalone,
    loading: eventsLoading,
    setActiveEvent
  } = useEvents();

  // A station may inspect another schedule without changing the venue-wide
  // active event (which also drives automatic pod assignment on admin clients).
  const [viewedEventId, setViewedEventId] = useState<string | null>(null);
  const activeEvent = !isCentralMode && viewedEventId
    ? events.find(event => event.id === viewedEventId) ?? sharedActiveEvent
    : sharedActiveEvent;

  const {
    reservations,
    blockedSlots,
    loading: reservationsLoading,
    addReservation,
    updateReservation,
    deleteReservation,
    setTimeslotAssignment,
    updateAssignmentPrice,
    moveAssignment,
    blockSlot,
    unblockSlot
  } = useTimeslots(activeEvent?.id);

  const { getFilteredPods, isAllPods, podCount: eventPodCount } = useEventPods(activeEvent?.id);
  const { assignedExperienceIds } = useEventExperiences(activeEvent?.id);

  // Filter experiences: if event has specific experiences assigned, only show those
  const filteredExperiences = useMemo(() => {
    if (assignedExperienceIds.length === 0) return experiences;
    return experiences.filter((exp) => assignedExperienceIds.includes(exp.id));
  }, [experiences, assignedExperienceIds]);

  const [newName, setNewName] = useState('');
  const [newFilm, setNewFilm] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const [showSummary, setShowSummary] = useState(false);
  const [editUnlocked, setEditUnlocked] = useState(false);
  const [showUnlockDialog, setShowUnlockDialog] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const [bookingUrl, setBookingUrl] = useState<string | null>(null);

  const getOrCreateBookingUrl = useCallback(async (): Promise<string | null> => {
    if (!activeEvent) return null;
    if (bookingUrl) return bookingUrl;
    try {
      const { data: existing } = await supabase
        .from('booking_tokens')
        .select('token')
        .eq('event_id', activeEvent.id)
        .eq('is_active', true)
        .maybeSingle();

      let tokenStr: string;
      if (existing?.token) {
        tokenStr = existing.token;
      } else {
        tokenStr = crypto.randomUUID().replace(/-/g, '').slice(0, 12);
        const { error } = await supabase
          .from('booking_tokens')
          .insert({ event_id: activeEvent.id, token: tokenStr, organization_id: organizationId });
        if (error) throw error;
      }

      const url = `${window.location.origin}/book/${tokenStr}`;
      setBookingUrl(url);
      return url;
    } catch {
      toast.error('Failed to generate booking link');
      return null;
    }
  }, [activeEvent, bookingUrl, organizationId]);

  const handleCopyBookingLink = useCallback(async () => {
    const url = await getOrCreateBookingUrl();
    if (!url) return;
    await navigator.clipboard.writeText(url);
    setLinkCopied(true);
    toast.success('Booking link copied to clipboard');
    setTimeout(() => setLinkCopied(false), 2000);
  }, [getOrCreateBookingUrl]);

  const computedStatus = activeEvent ? getComputedStatus(activeEvent) : null;
  const isCompleted = computedStatus === 'completed' || computedStatus === 'archived';
  const isLocked = isCompleted && !editUnlocked;

  const loading = eventsLoading || reservationsLoading;

  // Reset unlock state when switching events
  const handleSetActiveEvent = async (eventId: string) => {
    setEditUnlocked(false);
    setBookingUrl(null);
    if (isCentralMode) await setActiveEvent(eventId);
    else setViewedEventId(eventId);
  };

  // Create config from active event
  const config = activeEvent ? {
    startTime: activeEvent.start_time,
    endTime: activeEvent.end_time,
    slotDurationMinutes: activeEvent.slot_duration_minutes,
    defaultTicketPrice: activeEvent.default_ticket_price
  } : null;

  const sortedPods = useMemo(() => {
    const filtered = getFilteredPods(pods);
    return [...filtered].sort((a, b) => a.sort_order - b.sort_order);
  }, [pods, getFilteredPods]);

  const handleAddReservation = async () => {
    if (isCentralMode && !isLocked && newName.trim()) {
      setIsAdding(true);
      try {
        await addReservation(newName.trim(), newFilm.trim() || '');
        setNewName('');
        setNewFilm('');
      } catch (error) {
        toast.error(schedulingErrorMessage(error));
      } finally {
        setIsAdding(false);
      }
    }
  };

  if (loading && events.length === 0) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>);

  }

  // No active event selected
  if (!activeEvent) {
    const pastEvents = events
      .filter(e => getComputedStatus(e) === 'completed' || getComputedStatus(e) === 'archived')
      .sort((a, b) => b.event_date.localeCompare(a.event_date))
      .slice(0, 5);
    const upcomingEvents = events
      .filter(e => getComputedStatus(e) === 'upcoming')
      .sort((a, b) => a.event_date.localeCompare(b.event_date))
      .slice(0, 3);
    const hasOnlyPastEvents = events.length > 0 && upcomingEvents.length === 0 && pastEvents.length > 0;
    const hasUpcomingEvents = upcomingEvents.length > 0;

    const RecentEventsList = ({ eventsList, label }: { eventsList: typeof events; label: string }) => (
      eventsList.length > 0 ? (
        <div className="mt-6 w-full max-w-sm">
          <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">{label}</p>
          <div className="space-y-1.5">
            {eventsList.map(ev => (
              <button
                key={ev.id}
                onClick={() => handleSetActiveEvent(ev.id)}
                className="w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg text-sm text-left hover:bg-accent/50 transition-colors border border-transparent hover:border-border"
              >
                <span className="font-medium text-foreground truncate">{ev.series_name ? `${ev.series_name} — ${ev.name}` : ev.name}</span>
                <Badge variant="outline" className="shrink-0 text-xs">
                  {format(new Date(ev.event_date + 'T00:00:00'), 'MMM d')}
                </Badge>
              </button>
            ))}
          </div>
        </div>
      ) : null
    );

    if (events.length === 0) {
      return (
        <EmptyState
          icon="calendar"
          title="No Events Yet"
          description="Create your first event in the Events section to start managing timeslots."
          action={onManageEvents ? { label: 'Go to Events', onClick: onManageEvents } : undefined}
        />
      );
    }

    if (hasOnlyPastEvents) {
      return (
        <div className="flex flex-col items-center">
          <EmptyState
            icon="clock"
            title="No Active Events"
            description="All your events have ended. Review a past event below, or create a new one."
            action={onManageEvents ? { label: 'Create New Event', onClick: onManageEvents } : undefined}
          />
          <RecentEventsList eventsList={pastEvents} label="Recent events" />
        </div>
      );
    }

    if (hasUpcomingEvents) {
      return (
        <div className="flex flex-col items-center">
          <EmptyState
            icon="calendar"
            title="No Event Running Today"
            description="Your next event hasn't started yet. Jump to an upcoming or past event below."
            action={onManageEvents ? { label: 'View All Events', onClick: onManageEvents } : undefined}
          />
          <RecentEventsList eventsList={upcomingEvents} label="Upcoming" />
          {pastEvents.length > 0 && <RecentEventsList eventsList={pastEvents} label="Past events" />}
        </div>
      );
    }

    return (
      <EmptyState
        icon="calendar"
        title="No Events Available"
        description="Create an event in the Events section to get started."
        action={onManageEvents ? { label: 'Go to Events', onClick: onManageEvents } : undefined}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Event Selector Header */}
      <div className="flex items-center justify-between flex-wrap gap-4">
        <EventSelector
          events={events}
          activeEvent={activeEvent}
          eventDates={eventDates}
          series={series}
          standalone={standalone}
          onSelectEvent={handleSetActiveEvent}
          loading={eventsLoading}
          onManageEvents={onManageEvents} />

      </div>

      {/* Event details + View Toggle in one row */}
      <div className="flex-wrap gap-3 md:gap-4 w-full mx-0 px-4 md:px-[24px] py-4 md:py-[24px] flex-col md:flex-row flex md:items-center justify-between bg-secondary border border-primary rounded-xl">
        <div className="flex items-center gap-2 md:gap-3 flex-wrap">
          {activeEvent &&
          <>
              <h2 className="text-foreground font-extrabold font-sans text-base md:text-lg">{activeEvent.name}</h2>
              <Badge className="bg-primary text-primary-foreground text-xs shrink-0">
                {format(new Date(activeEvent.event_date + 'T00:00:00'), 'EEE, MMM d')}
              </Badge>
              <span className="text-muted-foreground/40 hidden md:inline">|</span>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Clock className="h-3.5 w-3.5" />
                <span className="text-sm md:text-base">{activeEvent.start_time} - {activeEvent.end_time}</span>
                <span className="text-muted-foreground/50">•</span>
                <span className="text-sm md:text-base">{activeEvent.slot_duration_minutes}min slots</span>
                {activeEvent.booking_mode === 'waitlist' && (
                  <><span className="text-muted-foreground/50">•</span>
                  <span className="inline-flex items-center gap-1 text-sm text-primary"><Users className="h-3 w-3" /> Waiting List</span></>
                )}
              </div>
            </>
          }
        </div>
        {isCentralMode && (
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleCopyBookingLink}>
              {linkCopied ? (
                <><Check className="w-3.5 h-3.5 mr-1.5" /> Copied!</>
              ) : (
                <><Link2 className="w-3.5 h-3.5 mr-1.5" /> Booking Link</>
              )}
            </Button>
            {activeEvent && (() => {
              // Compute date range for multi-day series
              let dateLabel: string;
              if (activeEvent.series_id) {
                const seriesEvents = events
                  .filter(e => e.series_id === activeEvent.series_id)
                  .sort((a, b) => a.event_date.localeCompare(b.event_date));
                if (seriesEvents.length > 1) {
                  const first = new Date(seriesEvents[0].event_date);
                  const last = new Date(seriesEvents[seriesEvents.length - 1].event_date);
                  dateLabel = `${format(first, 'MMMM d')} – ${format(last, 'd, yyyy')}`;
                } else {
                  dateLabel = format(new Date(activeEvent.event_date), 'MMMM d, yyyy');
                }
              } else {
                dateLabel = format(new Date(activeEvent.event_date), 'MMMM d, yyyy');
              }
              return (
                <QrPosterGenerator
                  eventName={activeEvent.series_name || activeEvent.name}
                  eventDate={dateLabel}
                  bookingUrl={bookingUrl || `${window.location.origin}/book/...`}
                  onEnsureUrl={getOrCreateBookingUrl}
                />
              );
            })()}
          </div>
        )}
      </div>

      {/* Locked banner for completed events (central only) */}
      {isCentralMode && isCompleted &&
      <div className="flex items-center justify-between p-3 rounded-lg border border-warning/50 bg-warning/10">
          <div className="flex items-center gap-2 text-sm text-warning-foreground dark:text-warning">
            {isLocked ? <Lock className="h-4 w-4" /> : <LockOpen className="h-4 w-4" />}
            <span className="font-medium">
              {isLocked ?
            'This event has ended. The timeline is locked to prevent accidental changes.' :
            'Editing unlocked — changes will affect this completed event.'}
            </span>
          </div>
          <Button
          variant="outline"
          size="sm"
          onClick={() => {
            if (isLocked) {
              setShowUnlockDialog(true);
            } else {
              setEditUnlocked(false);
            }
          }}>
          
            {isLocked ?
          <><LockOpen className="h-3.5 w-3.5 mr-1.5" /> Unlock Editing</> :

          <><Lock className="h-3.5 w-3.5 mr-1.5" /> Re-lock</>
          }
          </Button>
        </div>
      }

      {/* Unlock confirmation dialog */}
      <AlertDialog open={showUnlockDialog} onOpenChange={setShowUnlockDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Unlock completed event?</AlertDialogTitle>
            <AlertDialogDescription>
              This event has already ended. Unlocking it will allow you to modify bookings, 
              assignments, and pricing. Are you sure you want to edit this completed event?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => {setEditUnlocked(true);setShowUnlockDialog(false);}}>
              Yes, unlock editing
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add reservation form */}
      {isCentralMode && !isLocked &&
      <div className="flex flex-col sm:flex-row gap-2 p-4 rounded-lg bg-secondary/50 border border-border">
          <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="Guest name"
          className="flex-1 bg-background border-border" />

          <div className="flex gap-2">
            <Select value={newFilm} onValueChange={setNewFilm}>
              <SelectTrigger className="flex-1 sm:w-[200px] bg-background border-border">
                <SelectValue placeholder="Select film" />
              </SelectTrigger>
              <SelectContent>
                {filteredExperiences.map((exp) =>
              <SelectItem key={exp.id} value={exp.name}>
                    {exp.name}
                  </SelectItem>
              )}
              </SelectContent>
            </Select>
            <Button
            onClick={handleAddReservation}
            disabled={!newName.trim() || isAdding}
            className="shrink-0">

              {isAdding ?
            <Loader2 className="w-4 h-4 mr-2 animate-spin" /> :

            <Plus className="w-4 h-4 mr-2" />
            }
              Add
            </Button>
          </div>
        </div>
      }

      {/* View content */}
      <TimelineView
        pods={sortedPods}
        config={config}
        reservations={reservations}
        blockedSlots={blockedSlots}
        experiences={filteredExperiences}
        onAssignmentChange={setTimeslotAssignment}
        onMoveAssignment={moveAssignment}
        onUpdateReservation={updateReservation}
        onDeleteReservation={deleteReservation}
        onAddReservation={addReservation}
        onBlockSlot={blockSlot}
        onUnblockSlot={unblockSlot}
        isCentralMode={isCentralMode && !isLocked}
        onRequestSetup={isCentralMode && !isLocked ? onRequestSetup : undefined}
        onLaunch={isCentralMode && !isLocked ? onLaunch : undefined}
        onUpdateAssignmentPrice={updateAssignmentPrice} />

      {/* Session Summary (Central mode only) */}
      {isCentralMode && config &&
      <div className="border-t border-border pt-4">
          <div className="flex items-center justify-between mb-3">
            <Button
            variant="outline"
            size="sm"
            onClick={() => setShowSummary(!showSummary)}>

              <BarChart3 className="w-4 h-4 mr-2" />
              {showSummary ? 'Hide Summary' : 'Show Summary'}
            </Button>
          </div>
          {showSummary &&
        <SessionSummary
          reservations={reservations}
          blockedSlots={blockedSlots}
          pods={sortedPods}
          config={config}
          eventName={activeEvent.name}
          eventDate={activeEvent.event_date} />

        }
        </div>
      }
    </div>);

}
