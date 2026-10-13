import { useState, useEffect } from 'react';
import { format } from 'date-fns';
import { Switch } from '@/components/ui/switch';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Calendar } from '@/components/ui/calendar';

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { TimeslotEvent, CreateEventInput, BookingMode } from '@/hooks/useEvents';
import { Experience } from '@/hooks/useExperiences';
import { Pod } from '@/types/pod';
import { CalendarIcon, Trash2, Euro, Copy, ListOrdered, Users, CreditCard, MonitorPlay } from 'lucide-react';
import { ExperienceMultiSelect } from './ExperienceMultiSelect';
import { PodMultiSelect } from './PodMultiSelect';
import { EventDialogSection } from './EventDialogSection';
import { EventTimeZoneField } from './EventTimeZoneField';
import { normalizeEventTimeZone } from '@/lib/eventTimeZone';
import { cn } from '@/lib/utils';

interface EventConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  event: TimeslotEvent | null;
  onSave: (input: CreateEventInput, selectedPodIds: string[], selectedExperienceIds: string[]) => Promise<void>;
  onUpdate?: (id: string, updates: Partial<CreateEventInput & { status: string }>, selectedPodIds: string[], selectedExperienceIds: string[]) => Promise<void>;
  onDelete?: (id: string) => Promise<void>;
  onClone?: (id: string, newDate: string, newName?: string) => Promise<void>;
  onClearAllData?: () => Promise<void>;
  mode: 'create' | 'edit';
  pods?: Pod[];
  assignedPodIds?: string[];
  experiences?: Experience[];
  assignedExperienceIds?: string[];
}

export function EventConfigDialog({
  open,
  onOpenChange,
  event,
  onSave,
  onUpdate,
  onDelete,
  onClone,
  onClearAllData,
  mode,
  pods = [],
  assignedPodIds = [],
  experiences = [],
  assignedExperienceIds = [],
}: EventConfigDialogProps) {
  const [name, setName] = useState('');
  const [eventDate, setEventDate] = useState<Date | undefined>(new Date());
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('23:00');
  const [timeZone, setTimeZone] = useState('');
  const [slotDuration, setSlotDuration] = useState('30');
  const [defaultPrice, setDefaultPrice] = useState('0');
  const [status, setStatus] = useState<string>('upcoming');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedPodIds, setSelectedPodIds] = useState<string[]>([]);
  const [selectedExperienceIds, setSelectedExperienceIds] = useState<string[]>([]);
  const [bookingMode, setBookingMode] = useState<BookingMode>('timeslot');
  const [isFlatFee, setIsFlatFee] = useState(false);
  const [flatFeeAmount, setFlatFeeAmount] = useState('');
  const [requiresPrepayment, setRequiresPrepayment] = useState(false);
  const [kioskMode, setKioskMode] = useState(false);
  // Initialize / reset the form only when the dialog opens or the target event
  // changes. We intentionally exclude assignedPodIds / assignedExperienceIds here
  // because those arrays get new references on every react-query refetch, which
  // would otherwise wipe in-progress edits (e.g. resetting Booking Mode back to
  // Timeslot). Those are synced separately below.
  useEffect(() => {
    if (!open) return;
    if (event && mode === 'edit') {
      setName(event.name);
      setEventDate(new Date(event.event_date));
      setStartTime(event.start_time);
      setEndTime(event.end_time);
      setTimeZone(event.time_zone ?? '');
      setSlotDuration(event.slot_duration_minutes.toString());
      setDefaultPrice(event.default_ticket_price.toString());
      setStatus(event.status);
      setBookingMode(event.booking_mode || 'timeslot');
      setIsFlatFee(event.is_flat_fee || false);
      setFlatFeeAmount(event.flat_fee_amount != null ? event.flat_fee_amount.toString() : '');
      setRequiresPrepayment(event.requires_prepayment || false);
      setKioskMode(event.kiosk_mode || false);
    } else if (mode === 'create') {
      const today = new Date();
      setName(format(today, 'EEEE, MMM d'));
      setEventDate(today);
      setStartTime('18:00');
      setEndTime('23:00');
      setTimeZone('');
      setSlotDuration('30');
      setDefaultPrice('0');
      setStatus('upcoming');
      setBookingMode('timeslot');
      setIsFlatFee(false);
      setFlatFeeAmount('');
      setRequiresPrepayment(false);
      setKioskMode(false);
      setSelectedPodIds([]);
      setSelectedExperienceIds([]);
    }
  }, [event, mode, open]);

  // Sync assigned pods/experiences into selection (edit mode only). Kept in a
  // separate effect so refetches don't reset unrelated form fields.
  useEffect(() => {
    if (open && mode === 'edit') {
      setSelectedPodIds(assignedPodIds.length > 0 ? assignedPodIds : []);
    }
  }, [open, mode, assignedPodIds]);

  useEffect(() => {
    if (open && mode === 'edit') {
      setSelectedExperienceIds(assignedExperienceIds);
    }
  }, [open, mode, assignedExperienceIds]);

  // selectedPodIds: [] means all pods
  const getSelectedPodIds = (): string[] => selectedPodIds;

  const handleSave = async () => {
    const normalizedZone = normalizeEventTimeZone(timeZone);
    if (!name.trim() || !eventDate || !startTime || !endTime || !normalizedZone) return;
    
    setSaving(true);
    const input: CreateEventInput = {
      name: name.trim(),
      event_date: format(eventDate, 'yyyy-MM-dd'),
      start_time: startTime,
      end_time: endTime,
      time_zone: normalizedZone,
      slot_duration_minutes: parseInt(slotDuration, 10),
      default_ticket_price: parseFloat(defaultPrice) || 0,
      booking_mode: bookingMode,
      is_flat_fee: isFlatFee,
      flat_fee_amount: isFlatFee && flatFeeAmount ? parseFloat(flatFeeAmount) : null,
      requires_prepayment: requiresPrepayment,
      kiosk_mode: kioskMode,
    };

    const selectedPodIds = getSelectedPodIds();
    if (mode === 'create') {
      await onSave(input, selectedPodIds, selectedExperienceIds);
    } else if (mode === 'edit' && event && onUpdate) {
      await onUpdate(event.id, { ...input, status }, selectedPodIds, selectedExperienceIds);
    }
    
    setSaving(false);
    onOpenChange(false);
  };

  const handleDelete = async () => {
    if (event && onDelete) {
      await onDelete(event.id);
      onOpenChange(false);
    }
  };

  const handleClone = async () => {
    if (event && onClone && eventDate) {
      const tomorrow = new Date(eventDate);
      tomorrow.setDate(tomorrow.getDate() + 1);
      await onClone(event.id, format(tomorrow, 'yyyy-MM-dd'));
      onOpenChange(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background border-border max-w-md max-h-[90vh] flex flex-col gap-0 p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-border">
          <DialogTitle className="text-xl font-bold text-foreground">
            {mode === 'create' ? 'Create New Event' : 'Edit Event'}
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            {mode === 'create' 
              ? 'Set up a new event with date and time configuration'
              : 'Modify event settings and configuration'
            }
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-8 px-6 py-5 overflow-y-auto flex-1">
          {/* ── Event Details ── */}
          <EventDialogSection title="Event Details" icon={<CalendarIcon className="h-3.5 w-3.5" />}>
            <div className="space-y-2">
              <Label htmlFor="event-name" className="text-foreground">
                Event Name
              </Label>
              <Input
                id="event-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Friday Night VR"
                className="bg-card border-border text-foreground"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-foreground">Event Date</Label>
              <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      'w-full justify-start text-left font-normal bg-card border-border',
                      !eventDate && 'text-muted-foreground'
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {eventDate ? format(eventDate, 'PPP') : 'Pick a date'}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="single"
                    selected={eventDate}
                    onSelect={(date) => {
                      setEventDate(date);
                      setDatePickerOpen(false);
                      // Auto-update name if it's default format
                      if (date && name === format(eventDate || new Date(), 'EEEE, MMM d')) {
                        setName(format(date, 'EEEE, MMM d'));
                      }
                    }}
                    initialFocus
                    className="pointer-events-auto"
                  />
                </PopoverContent>
              </Popover>
            </div>
          </EventDialogSection>

          {/* ── Schedule ── */}
          <EventDialogSection title="Schedule" icon={<ListOrdered className="h-3.5 w-3.5" />}>
            <EventTimeZoneField value={timeZone} onChange={setTimeZone} />
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="start-time" className="text-foreground">
                  Start Time
                </Label>
                <Input
                  id="start-time"
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="bg-card border-border text-foreground"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="end-time" className="text-foreground">
                  End Time
                </Label>
                <Input
                  id="end-time"
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="bg-card border-border text-foreground"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="slot-duration" className="text-foreground">
                Slot Duration (minutes)
              </Label>
              <Input
                id="slot-duration"
                type="number"
                min="5"
                max="120"
                step="5"
                value={slotDuration}
                onChange={(e) => setSlotDuration(e.target.value)}
                className="bg-card border-border text-foreground"
              />
            </div>
          </EventDialogSection>

          {/* ── Pricing ── */}
          <EventDialogSection title="Pricing" icon={<Euro className="h-3.5 w-3.5" />}>
            <div className="flex items-center justify-between rounded-lg border border-border p-3 bg-card">
              <div className="space-y-0.5">
                <Label className="text-foreground text-sm font-medium">Flat Fee Event</Label>
                <p className="text-xs text-muted-foreground">
                  Enable if you're paid a flat fee (ticket price stays editable)
                </p>
              </div>
              <Switch
                checked={isFlatFee}
                onCheckedChange={(checked) => {
                  setIsFlatFee(checked);
                  if (checked) setDefaultPrice('0');
                }}
              />
            </div>

            {isFlatFee && (
              <div className="space-y-2">
                <Label htmlFor="flat-fee-amount" className="text-foreground flex items-center gap-2">
                  <Euro className="h-4 w-4" />
                  Flat Fee Amount
                  {event?.series_id && <span className="text-xs text-muted-foreground">(series-level)</span>}
                </Label>
                <Input
                  id="flat-fee-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={flatFeeAmount}
                  onChange={(e) => setFlatFeeAmount(e.target.value)}
                  placeholder="e.g., 500"
                  className="bg-card border-border text-foreground"
                />
              </div>
            )}

            <div className="space-y-2">
              <Label htmlFor="default-price" className="text-foreground flex items-center gap-2">
                <Euro className="h-4 w-4" />
                Default Ticket Price
                {isFlatFee && <span className="text-xs text-muted-foreground">(flat fee event)</span>}
              </Label>
              <Input
                id="default-price"
                type="number"
                min="0"
                step="0.01"
                value={defaultPrice}
                onChange={(e) => setDefaultPrice(e.target.value)}
                className="bg-card border-border text-foreground"
              />
            </div>

            {!isFlatFee && (
              <div className="flex items-center justify-between rounded-lg border border-border p-3 bg-card">
                <div className="space-y-0.5">
                  <Label className="text-foreground text-sm font-medium flex items-center gap-2">
                    <CreditCard className="h-4 w-4" />
                    Require Prepayment
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Guests must pay when booking their timeslot
                  </p>
                </div>
                <Switch
                  checked={requiresPrepayment}
                  onCheckedChange={setRequiresPrepayment}
                />
              </div>
            )}
          </EventDialogSection>

          {/* ── Booking & Playback ── */}
          <EventDialogSection title="Booking & Playback" icon={<Users className="h-3.5 w-3.5" />}>
            <div className="space-y-2">
              <Label className="text-foreground">Booking Mode</Label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setBookingMode('timeslot')}
                  className={cn(
                    'flex flex-col items-center gap-1.5 p-3 rounded-md border text-sm transition-all',
                    bookingMode === 'timeslot'
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:border-primary/50'
                  )}
                >
                  <ListOrdered className="h-4 w-4" />
                  <span className="font-medium">Timeslot</span>
                  <span className="text-[10px] text-center leading-tight">Visitor picks a time</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBookingMode('waitlist')}
                  className={cn(
                    'flex flex-col items-center gap-1.5 p-3 rounded-md border text-sm transition-all',
                    bookingMode === 'waitlist'
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:border-primary/50'
                  )}
                >
                  <Users className="h-4 w-4" />
                  <span className="font-medium">Waiting List</span>
                  <span className="text-[10px] text-center leading-tight">Auto-assign next slot</span>
                </button>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-lg border border-border p-3 bg-card">
              <div className="space-y-0.5">
                <Label className="text-foreground text-sm font-medium flex items-center gap-2">
                  <MonitorPlay className="h-4 w-4" />
                  Kiosk Mode
                </Label>
                <p className="text-xs text-muted-foreground">
                  Headsets auto-play their booked timeslot experience on wake — no operator launch needed
                </p>
              </div>
              <Switch
                checked={kioskMode}
                onCheckedChange={setKioskMode}
              />
            </div>
          </EventDialogSection>

          {/* ── Assignments ── */}
          {(pods.length > 0 || experiences.length > 0) && (
            <EventDialogSection
              title="Assignments"
              description="Limit which pods and experiences are available for this event."
            >
              {pods.length > 0 && (
                <PodMultiSelect
                  pods={pods}
                  selectedIds={selectedPodIds}
                  onSelectionChange={setSelectedPodIds}
                />
              )}

              {experiences.length > 0 && (
                <ExperienceMultiSelect
                  experiences={experiences}
                  selectedIds={selectedExperienceIds}
                  onSelectionChange={setSelectedExperienceIds}
                />
              )}
            </EventDialogSection>
          )}

          {/* ── Status & Management (edit mode) ── */}
          {mode === 'edit' && (
            <EventDialogSection title="Status">
              <div className="space-y-2">
                <Label className="text-foreground">Status</Label>
                <Select value={status} onValueChange={setStatus}>
                  <SelectTrigger className="bg-card border-border">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="upcoming">Upcoming</SelectItem>
                    <SelectItem value="active">Active</SelectItem>
                    <SelectItem value="completed">Completed</SelectItem>
                    <SelectItem value="archived">Archived</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {event?.series_name && (
                <div className="p-3 rounded-lg bg-primary/10 border border-primary/20">
                  <p className="text-sm font-medium text-foreground flex items-center gap-2">
                    <span className="text-primary">📅</span>
                    Part of Series: {event.series_name}
                  </p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Changes here only affect this day. Use Set Series Time Zone in Events to update the venue zone for all days.
                  </p>
                </div>
              )}
            </EventDialogSection>
          )}

          {mode === 'edit' && event && (
            <div className="pt-2 space-y-2">
              {onClone && (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={handleClone}
                >
                  <Copy className="h-4 w-4 mr-2" />
                  Clone to Tomorrow
                </Button>
              )}
              
              {onClearAllData && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="outline" className="w-full text-warning hover:text-warning/80">
                      <Trash2 className="h-4 w-4 mr-2" />
                      Clear All Reservations
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-background border-border">
                    <AlertDialogHeader>
                      <AlertDialogTitle>Clear All Reservations?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will delete all reservations and blocked slots for this event. The event itself will be kept.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={onClearAllData}
                        className="bg-warning text-warning-foreground hover:bg-warning/90"
                      >
                        Clear All
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}

              {onDelete && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button variant="destructive" className="w-full">
                      <Trash2 className="h-4 w-4 mr-2" />
                      Delete Event
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent className="bg-background border-border">
                    <AlertDialogHeader>
                      <AlertDialogTitle>Delete Event?</AlertDialogTitle>
                      <AlertDialogDescription>
                        This will permanently delete the event and all its reservations. This action cannot be undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={handleDelete}
                        className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                      >
                        Delete
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-border">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-border text-foreground"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            disabled={saving || !name.trim() || !eventDate || !normalizeEventTimeZone(timeZone)}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {saving ? 'Saving...' : mode === 'create' ? 'Create Event' : 'Save Changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
