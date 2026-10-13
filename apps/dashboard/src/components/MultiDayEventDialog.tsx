import { useState, useEffect } from 'react';
import { format, addDays, differenceInDays } from 'date-fns';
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
import { CreateSeriesInput } from '@/hooks/useEvents';
import { Experience } from '@/hooks/useExperiences';
import { Pod } from '@/types/pod';
import { CalendarIcon, CalendarRange, Euro, CreditCard, MonitorPlay, ListOrdered, Users } from 'lucide-react';
import { cn } from '@/lib/utils';
import { DateRange } from 'react-day-picker';
import { BookingMode } from '@/hooks/useEvents';
import { ExperienceMultiSelect } from './ExperienceMultiSelect';
import { PodMultiSelect } from './PodMultiSelect';
import { EventDialogSection } from './EventDialogSection';
import { EventTimeZoneField } from './EventTimeZoneField';
import { normalizeEventTimeZone } from '@/lib/eventTimeZone';

interface MultiDayEventDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (input: CreateSeriesInput, selectedPodIds: string[], selectedExperienceIds: string[]) => Promise<void>;
  pods?: Pod[];
  experiences?: Experience[];
}

export function MultiDayEventDialog({
  open,
  onOpenChange,
  onSave,
  pods = [],
  experiences = [],
}: MultiDayEventDialogProps) {
  const [name, setName] = useState('');
  const [dateRange, setDateRange] = useState<DateRange | undefined>({
    from: new Date(),
    to: addDays(new Date(), 2),
  });
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('23:00');
  const [timeZone, setTimeZone] = useState('');
  const [slotDuration, setSlotDuration] = useState('30');
  const [defaultPrice, setDefaultPrice] = useState('0');
  const [datePickerOpen, setDatePickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [selectedPodIds, setSelectedPodIds] = useState<string[]>([]);
  const [selectedExperienceIds, setSelectedExperienceIds] = useState<string[]>([]);
  const [isFlatFee, setIsFlatFee] = useState(false);
  const [flatFeeAmount, setFlatFeeAmount] = useState('');
  const [requiresPrepayment, setRequiresPrepayment] = useState(false);
  const [kioskMode, setKioskMode] = useState(false);
  const [bookingMode, setBookingMode] = useState<BookingMode>('timeslot');

  // Reset form when dialog opens
  useEffect(() => {
    if (open) {
      const today = new Date();
      setName('');
      setDateRange({ from: today, to: addDays(today, 2) });
      setStartTime('18:00');
      setEndTime('23:00');
      setTimeZone('');
      setSlotDuration('30');
      setDefaultPrice('0');
      setSelectedPodIds([]);
      setSelectedExperienceIds([]);
      setIsFlatFee(false);
      setFlatFeeAmount('');
      setRequiresPrepayment(false);
      setKioskMode(false);
      setBookingMode('timeslot');
    }
  }, [open]);

  const dayCount = dateRange?.from && dateRange?.to 
    ? differenceInDays(dateRange.to, dateRange.from) + 1 
    : 0;

  const handleSave = async () => {
    const normalizedZone = normalizeEventTimeZone(timeZone);
    if (!name.trim() || !dateRange?.from || !dateRange?.to || !normalizedZone) return;
    
    setSaving(true);
    await onSave({
      name: name.trim(),
      startDate: dateRange.from,
      endDate: dateRange.to,
      start_time: startTime,
      end_time: endTime,
      time_zone: normalizedZone,
      slot_duration_minutes: parseInt(slotDuration, 10),
      default_ticket_price: parseFloat(defaultPrice) || 0,
      is_flat_fee: isFlatFee,
      flat_fee_amount: isFlatFee && flatFeeAmount ? parseFloat(flatFeeAmount) : null,
      requires_prepayment: requiresPrepayment,
      kiosk_mode: kioskMode,
      booking_mode: bookingMode,
    }, selectedPodIds, selectedExperienceIds);
    
    setSaving(false);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background border-border max-w-md max-h-[90vh] flex flex-col gap-0 p-0">
        <DialogHeader className="px-6 pt-6 pb-4 border-b border-border">
          <DialogTitle className="text-xl font-bold text-foreground flex items-center gap-2">
            <CalendarRange className="h-5 w-5" />
            Create Multi-Day Event
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Create an event series spanning multiple days with the same configuration.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-8 px-6 py-5 overflow-y-auto flex-1">
          {/* ── Event Details ── */}
          <EventDialogSection title="Event Details" icon={<CalendarRange className="h-3.5 w-3.5" />}>
            <div className="space-y-2">
              <Label htmlFor="series-name" className="text-foreground">
                Event Series Name
              </Label>
              <Input
                id="series-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., VR Festival 2026"
                className="bg-card border-border text-foreground"
              />
            </div>

            <div className="space-y-2">
              <Label className="text-foreground">Date Range</Label>
              <Popover open={datePickerOpen} onOpenChange={setDatePickerOpen}>
                <PopoverTrigger asChild>
                  <Button
                    variant="outline"
                    className={cn(
                      'w-full justify-start text-left font-normal bg-card border-border',
                      !dateRange && 'text-muted-foreground'
                    )}
                  >
                    <CalendarIcon className="mr-2 h-4 w-4" />
                    {dateRange?.from ? (
                      dateRange.to ? (
                        <>
                          {format(dateRange.from, 'MMM d')} - {format(dateRange.to, 'MMM d, yyyy')}
                          <span className="ml-auto text-muted-foreground">
                            ({dayCount} day{dayCount !== 1 ? 's' : ''})
                          </span>
                        </>
                      ) : (
                        format(dateRange.from, 'PPP')
                      )
                    ) : (
                      'Pick date range'
                    )}
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="range"
                    defaultMonth={dateRange?.from}
                    selected={dateRange}
                    onSelect={setDateRange}
                    numberOfMonths={2}
                    className="rounded-md border pointer-events-auto"
                  />
                  <div className="p-2 border-t flex justify-end">
                    <Button
                      size="sm"
                      onClick={() => setDatePickerOpen(false)}
                      disabled={!dateRange?.from || !dateRange?.to}
                    >
                      Confirm
                    </Button>
                  </div>
                </PopoverContent>
              </Popover>
            </div>
          </EventDialogSection>

          {/* ── Daily Schedule ── */}
          <EventDialogSection title="Daily Schedule" icon={<CalendarIcon className="h-3.5 w-3.5" />}>
            <EventTimeZoneField value={timeZone} onChange={setTimeZone} />
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="start-time" className="text-foreground">
                  Daily Start Time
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
                  Daily End Time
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
                  Enable if you're paid a flat fee for the entire series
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
                  Flat Fee Amount <span className="text-xs text-muted-foreground">(for entire series)</span>
                </Label>
                <Input
                  id="flat-fee-amount"
                  type="number"
                  min="0"
                  step="0.01"
                  value={flatFeeAmount}
                  onChange={(e) => setFlatFeeAmount(e.target.value)}
                  placeholder="e.g., 1500"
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
              description="Limit which pods and experiences are available for this series."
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

          {/* Preview */}
          {dayCount > 0 && name && (
            <div className="p-3 rounded-lg bg-card/50 border border-border">
              <p className="text-sm font-medium text-foreground mb-2">Preview</p>
              <p className="text-xs text-muted-foreground">
                This will create {dayCount} event{dayCount !== 1 ? 's' : ''}:
              </p>
              <ul className="text-xs text-muted-foreground mt-1 space-y-0.5 max-h-24 overflow-y-auto">
                {dateRange?.from && dateRange?.to && Array.from({ length: Math.min(dayCount, 5) }).map((_, i) => {
                  const date = addDays(dateRange.from!, i);
                  return (
                    <li key={i} className="flex items-center gap-2">
                      <span className="text-foreground">• {name} - Day {i + 1}</span>
                      <span>({format(date, 'EEE, MMM d')})</span>
                    </li>
                  );
                })}
                {dayCount > 5 && (
                  <li className="text-muted-foreground italic">... and {dayCount - 5} more</li>
                )}
              </ul>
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
            disabled={saving || !name.trim() || !dateRange?.from || !dateRange?.to || !normalizeEventTimeZone(timeZone)}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            {saving ? 'Creating...' : `Create ${dayCount} Event${dayCount !== 1 ? 's' : ''}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
