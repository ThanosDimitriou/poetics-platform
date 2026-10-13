import { useState, useEffect, useCallback, useRef } from 'react';
import { bookingAttemptKey, clearBookingAttempt } from '@/lib/bookingAttempt';
import { useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { format } from 'date-fns';
import { z } from 'zod';
import QRCode from 'qrcode';
import { CalendarDays, Clock, Check, Loader2, AlertCircle, Film, ChevronLeft, ChevronDown, ScanLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { clampAvailableSlots, sumAvailableSlots } from '@/lib/bookingAvailability';
import { cn } from '@/lib/utils';
import poeticsLogoWhite from '@/assets/poetics-logo-white.svg';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

interface Experience {
  id: string;
  name: string;
  duration_minutes: number;
}

interface SlotAvailability {
  timeslot: string;
  available: number;
  total: number;
  slot_starts_at?: string;
}

interface EventInfo {
  name: string;
  event_date: string;
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
  booking_mode: 'timeslot' | 'waitlist';
  status: string;
  requires_prepayment: boolean;
  default_ticket_price: number;
  time_zone?: string | null;
  booking_configured?: boolean;
}

interface DateOption {
  event_id: string;
  event: EventInfo;
  experiences: Experience[];
  availability: SlotAvailability[];
}

const bookingSchema = z.object({
  guest_name: z.string().trim().min(1, 'Name is required').max(100),
  guest_email: z.string().trim().email('Please enter a valid email').max(255),
});

type BookingStep = 'loading' | 'date' | 'experience' | 'timeslot' | 'details' | 'confirming' | 'confirmed' | 'error' | 'payment_cancelled';

function getStepLabels(hasMultipleDates: boolean, isWaitlist: boolean) {
  if (isWaitlist) {
    return hasMultipleDates
      ? ['Date', 'Experience', 'Details'] as const
      : ['Experience', 'Details'] as const;
  }
  return hasMultipleDates
    ? ['Date', 'Experience', 'Time', 'Details'] as const
    : ['Experience', 'Time', 'Details'] as const;
}

function stepToIndex(step: BookingStep, hasMultipleDates: boolean, isWaitlist: boolean): number {
  const labels = getStepLabels(hasMultipleDates, isWaitlist);
  const stepToLabel: Record<string, string> = {
    date: 'Date',
    experience: 'Experience',
    timeslot: 'Time',
    details: 'Details',
    confirming: 'Details',
  };
  const label = stepToLabel[step];
  if (!label) return -1;
  return labels.findIndex((currentLabel) => currentLabel === label);
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

function StepIndicator({ currentStep, singleExperience, hasMultipleDates, isWaitlist }: { currentStep: BookingStep; singleExperience: boolean; hasMultipleDates: boolean; isWaitlist: boolean }) {
  const labels = getStepLabels(hasMultipleDates, isWaitlist);
  const activeIndex = stepToIndex(currentStep, hasMultipleDates, isWaitlist);
  if (activeIndex < 0) return null;

  return (
    <div className="flex items-center justify-center gap-6 max-w-xs mx-auto">
      {labels.map((label, i) => {
        const isCompleted = i < activeIndex || (label === 'Experience' && singleExperience && activeIndex > i);
        const isActive = i === activeIndex;

        return (
          <div key={label} className="flex flex-col items-center gap-1.5">
            <div
              className={cn(
                'w-2 h-2 rounded-full transition-colors',
                isCompleted
                  ? 'bg-primary'
                  : isActive
                    ? 'bg-foreground'
                    : 'bg-muted-foreground/30'
              )}
            />
            <span
              className={cn(
                'text-[11px] font-medium',
                isActive ? 'text-foreground' : isCompleted ? 'text-primary' : 'text-muted-foreground/50'
              )}
            >
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}

/** Renders the guest's QR check-in code on the confirmation screen.
 *  Data format: poetics-booking:{booking_id} — scanned by operator check-in. */
function QrCheckinCode({ bookingId, bookingCode }: { bookingId: string; bookingCode: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const qrData = `poetics-booking:${bookingId}`;
    QRCode.toCanvas(canvasRef.current, qrData, {
      width: 200,
      margin: 2,
      color: { dark: '#000000', light: '#ffffff' },
      errorCorrectionLevel: 'M',
    }).catch(console.error);
  }, [bookingId]);

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="rounded-xl border-2 border-border bg-white p-4 shadow-sm">
        <canvas ref={canvasRef} className="block" />
      </div>
      <div className="flex flex-col items-center gap-1">
        <p className="text-xs text-muted-foreground uppercase tracking-wider">Check-in Code</p>
        <p className="text-3xl font-bold font-mono tracking-[0.3em] text-foreground">{bookingCode}</p>
      </div>
      <p className="text-xs text-muted-foreground flex items-center gap-1.5">
        <ScanLine className="w-3.5 h-3.5" />
        Show this QR code or 6-digit code at check-in
      </p>
    </div>
  );
}

const DEFAULT_CONSENT_SECTIONS = [
  {
    title: 'Understanding of Risks',
    body: 'I understand that the use of virtual reality (VR) equipment may cause dizziness, nausea, disorientation, headache, eye strain, loss of balance, or other temporary discomforts. In rare cases, individuals with a history of epileptic seizures or photosensitivity may experience symptoms during or after VR use.\nFor minors, VR use may involve heightened risks including dizziness, risk of falls or collisions, and potential effects on visual development at younger ages.',
  },
  {
    title: 'Health Responsibility',
    body: 'I declare that, to the best of my knowledge, I do not suffer from medical conditions that make VR use unsafe, including epilepsy, photosensitivity, serious heart disease, severe psychiatric disorders, or significant balance or vision problems.\nIf I am the parent or legal guardian of a minor participant, I confirm that the minor does not suffer from epilepsy, photosensitivity, serious heart or respiratory conditions, significant vision or balance issues, or psychological or psychiatric disorders that could make VR participation unsafe.',
  },
  {
    title: 'Equipment Use and Safety',
    body: 'I agree to use all VR equipment strictly according to the instructions provided by Poetics staff. I will remain seated or standing only in the designated area and avoid sudden movements or unsafe behavior. I will respect the equipment, venue, and other participants.\nIf I feel any discomfort (including dizziness, nausea, panic, pain, or visual disturbance), I will immediately stop the experience, remove the VR equipment, and notify staff.',
  },
  {
    title: 'Supervision of Minors',
    body: 'If the participant is a minor, the parent or legal guardian assumes full responsibility for supervising the minor during the VR experience, remaining present on-site and ensuring the minor follows all instructions and stops the experience immediately if discomfort occurs.',
  },
  {
    title: 'Voluntary Participation & Liability Waiver',
    body: 'Participation in the Poetics VR experience is voluntary. I acknowledge that VR experiences involve inherent risks and voluntarily assume all risks related to my participation.\nTo the fullest extent permitted by applicable law, I waive any claims, demands, or legal actions against Poetics, its partners, affiliates, employees, and agents for any physical, psychological, or material injury arising from participation in the Poetics VR experience, except in cases of fraud or gross negligence.',
  },
];

export default function BookingPage() {
  const { token, status: routeStatus } = useParams<{ token: string; status?: string }>();

  const [step, setStep] = useState<BookingStep>('loading');
  const [errorMessage, setErrorMessage] = useState('');

  // Multi-day state
  const [isSeries, setIsSeries] = useState(false);
  const [seriesName, setSeriesName] = useState<string | null>(null);
  const [dateOptions, setDateOptions] = useState<DateOption[]>([]);
  const [selectedDateOption, setSelectedDateOption] = useState<DateOption | null>(null);

  // Current event/availability (derived from selected date or single event)
  const [event, setEvent] = useState<EventInfo | null>(null);
  const [experiences, setExperiences] = useState<Experience[]>([]);
  const [availability, setAvailability] = useState<SlotAvailability[]>([]);

  const [selectedExperience, setSelectedExperience] = useState<Experience | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<string | null>(null);
  const [guestName, setGuestName] = useState('');
  const [guestEmail, setGuestEmail] = useState('');
  const [agreedToTerms, setAgreedToTerms] = useState(false);
  const [isMinor, setIsMinor] = useState(false);
  const [guardianConsent, setGuardianConsent] = useState(false);
  const bookingInFlight = useRef(false);
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [consentSections, setConsentSections] = useState<{title: string; body: string}[]>(DEFAULT_CONSENT_SECTIONS);
  const [consentAdultLabel, setConsentAdultLabel] = useState('I have read and agree to the Consent & Liability Release Statement.');
  const [consentMinorLabel, setConsentMinorLabel] = useState('I am the parent or legal guardian. I have read the Consent & Liability Release and agree on behalf of the minor, assuming full responsibility for their supervision and safety.');

  const [confirmedBooking, setConfirmedBooking] = useState<{
    booking_id: string;
    booking_code: string;
    guest_name: string;
    timeslot: string;
    experience: string;
    event_date?: string;
    event_name?: string;
    event_time_zone?: string;
    slot_starts_at?: string;
  } | null>(null);

  const singleExperience = experiences.length === 1;
  const isWaitlist = event?.booking_mode === 'waitlist';

  const fetchAvailability = useCallback(async () => {
    try {
      const clientLocalTime = `${String(new Date().getHours()).padStart(2,'0')}:${String(new Date().getMinutes()).padStart(2,'0')}`;
      const res = await fetch(`${SUPABASE_URL}/functions/v1/get-availability`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({ token, client_local_time: clientLocalTime }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to load booking page');
      }
      const data = await res.json();

      if (data.is_series && data.dates && data.dates.length > 1) {
        // Multi-day series
        setIsSeries(true);
        setSeriesName(data.series_name);
        setDateOptions(data.dates);
        setStep('date');
      } else {
        // Single event
        if (data.event?.booking_configured === false) throw new Error('Booking setup is incomplete. Please contact the venue to confirm its time zone.');
        setIsSeries(false);
        setEvent(data.event);
        setExperiences(data.experiences);
        setAvailability(data.availability);

        if (data.experiences.length === 1) {
          setSelectedExperience(data.experiences[0]);
          if (data.event.booking_mode === 'waitlist') {
            setStep('details');
          } else {
            setStep('timeslot');
          }
        } else {
          setStep('experience');
        }
      }
    } catch (error: unknown) {
      setStep('error');
      setErrorMessage(getErrorMessage(error, 'Something went wrong'));
    }
  }, [token]);

  const selectDate = (dateOption: DateOption) => {
    if (dateOption.event.booking_configured === false) return;
    setSelectedDateOption(dateOption);
    setEvent(dateOption.event);
    setExperiences(dateOption.experiences);
    setAvailability(dateOption.availability);
    setSelectedExperience(null);
    setSelectedSlot(null);

    if (dateOption.experiences.length === 1) {
      setSelectedExperience(dateOption.experiences[0]);
      if (dateOption.event.booking_mode === 'waitlist') {
        setStep('details');
      } else {
        setStep('timeslot');
      }
    } else {
      setStep('experience');
    }
  };

  const fetchConfirmedBooking = useCallback(async (bookingId: string | null, sessionId: string, signal: AbortSignal) => {
    try {
      // Poll a few times since the webhook may still be processing
      for (let i = 0; i < 10; i++) {
        if (signal.aborted) return;
        const res = await fetch(`${SUPABASE_URL}/functions/v1/verify-checkout-session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            booking_id: bookingId,
            session_id: sessionId,
          }),
          signal,
        });

        if (res.ok) {
          const data = await res.json();
          if (signal.aborted) return;
          if (data.booking) {
            if (token) clearBookingAttempt(token);
            setConfirmedBooking({
              booking_id: data.booking.booking_id,
              booking_code: data.booking.booking_code,
              guest_name: data.booking.guest_name,
              timeslot: data.booking.timeslot,
              experience: data.booking.experience,
              event_date: data.booking.event_date,
              event_name: data.booking.event_name,
              event_time_zone: data.booking.event_time_zone,
              slot_starts_at: data.booking.slot_starts_at,
            });
            setStep('confirmed');
            return;
          }
        }

        if (res.status !== 202 && res.status !== 503) {
          const data = await res.json().catch(() => ({}));
          throw new Error(data.error || 'We could not confirm your payment yet.');
        }

        await new Promise(r => setTimeout(r, 2000));
      }
      if (signal.aborted) return;
      setStep('error');
      setErrorMessage('Payment confirmation is still processing. Refresh this confirmation page in a moment to check its status.');
    } catch (error: unknown) {
      if (signal.aborted) return;
      setStep('error');
      setErrorMessage(getErrorMessage(error, 'We could not confirm your payment yet.'));
    }
  }, [token]);

  useEffect(() => {
    if (!token) {
      setStep('error');
      setErrorMessage('Invalid booking link');
      return;
    }

    // Handle return from Stripe
    if (routeStatus === 'success') {
      const params = new URLSearchParams(window.location.search);
      const bookingId = params.get('booking_id');
      const sessionId = params.get('session_id');
      if (sessionId) {
        const controller = new AbortController();
        void fetchConfirmedBooking(bookingId, sessionId, controller.signal);
        return () => controller.abort();
      } else {
        setStep('error');
        setErrorMessage('Missing payment confirmation details. Please refresh this page.');
      }
      return;
    }
    if (routeStatus === 'cancel') {
      setStep('payment_cancelled');
      void fetchAvailability();
      return;
    }

    void fetchAvailability();
  }, [token, routeStatus, fetchAvailability, fetchConfirmedBooking]);

  const handleBook = async () => {
    if (bookingInFlight.current) return;
    const validation = bookingSchema.safeParse({ guest_name: guestName, guest_email: guestEmail });
    if (!validation.success) {
      const errors: Record<string, string> = {};
      validation.error.issues.forEach((issue) => {
        errors[issue.path[0] as string] = issue.message;
      });
      setFormErrors(errors);
      return;
    }
    if (!agreedToTerms) {
      setFormErrors({ terms: isMinor ? 'Guardian consent is required' : 'You must agree to the terms and conditions' });
      return;
    }
    setFormErrors({});
    if (!token || !selectedExperience || event?.booking_configured === false) return;
    bookingInFlight.current = true;
    setStep('confirming');

    const requiresPrepayment = event?.requires_prepayment && (event?.default_ticket_price ?? 0) > 0;

    try {
      const idempotencyKey = await bookingAttemptKey(token, {
        guest_name: guestName.trim(), guest_email: guestEmail.trim().toLowerCase(),
        experience_id: selectedExperience.id, event_id: selectedDateOption?.event_id || null,
        timeslot: selectedSlot, waitlist: isWaitlist || false,
      });
      if (requiresPrepayment) {
        // Redirect to Stripe Checkout
        const res = await fetch(`${SUPABASE_URL}/functions/v1/create-checkout-session`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'apikey': SUPABASE_ANON_KEY,
            'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
          },
          body: JSON.stringify({
            token,
            idempotency_key: idempotencyKey,
            guest_name: guestName.trim(),
            guest_email: guestEmail.trim(),
            experience_id: selectedExperience!.id,
            timeslot: selectedSlot || undefined,
            event_id: selectedDateOption?.event_id,
            waitlist: isWaitlist || false,
            client_now: new Date().toISOString(),
            client_local_time: `${String(new Date().getHours()).padStart(2,'0')}:${String(new Date().getMinutes()).padStart(2,'0')}`,
            client_local_date: `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}-${String(new Date().getDate()).padStart(2,'0')}`,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          if (res.status === 409 && /expired/i.test(data.error || '')) clearBookingAttempt(token);
          throw new Error(data.error || 'Failed to start payment');
        }
        // Redirect to Stripe
        window.location.href = data.url;
        return;
      }

      // Direct booking (no payment)
      const res = await fetch(`${SUPABASE_URL}/functions/v1/book-slot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'apikey': SUPABASE_ANON_KEY,
          'Authorization': `Bearer ${SUPABASE_ANON_KEY}`,
        },
        body: JSON.stringify({
          token,
          idempotency_key: idempotencyKey,
          guest_name: guestName.trim(),
          guest_email: guestEmail.trim(),
          experience_id: selectedExperience!.id,
          timeslot: selectedSlot || undefined,
          event_id: selectedDateOption?.event_id,
          waitlist: isWaitlist || false,
          client_now: new Date().toISOString(),
          client_local_time: `${String(new Date().getHours()).padStart(2,'0')}:${String(new Date().getMinutes()).padStart(2,'0')}`,
          client_local_date: `${new Date().getFullYear()}-${String(new Date().getMonth()+1).padStart(2,'0')}-${String(new Date().getDate()).padStart(2,'0')}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        if (res.status === 409 && /expired/i.test(data.error || '')) clearBookingAttempt(token);
        throw new Error(data.error || 'Booking failed');
      }
      clearBookingAttempt(token);
      setConfirmedBooking({
        booking_id: data.booking.booking_id,
        booking_code: data.booking.booking_code,
        guest_name: data.booking.guest_name,
        timeslot: data.booking.timeslot,
        experience: data.booking.experience,
        event_date: data.booking.event_date,
        event_name: data.booking.event_name,
        event_time_zone: data.booking.event_time_zone,
        slot_starts_at: data.booking.slot_starts_at,
      });
      setStep('confirmed');
    } catch (error: unknown) {
      setStep('details');
      setFormErrors({ form: getErrorMessage(error, 'Booking failed. Please try again.') });
    } finally {
      bookingInFlight.current = false;
    }
  };

  const formatSlotTime = (slot: string) => {
    const [start] = slot.split('-');
    return formatTime12(start);
  };

  const formatSlotRange = (slot: string) => {
    const [start, end] = slot.split('-');
    return `${formatTime12(start)} – ${formatTime12(end)}`;
  };

  const formatTime12 = (time: string) => {
    const [h, m] = time.split(':').map(Number);
    const period = h >= 12 ? 'PM' : 'AM';
    const hour12 = h % 12 || 12;
    return `${hour12}:${m.toString().padStart(2, '0')} ${period}`;
  };

  const availableSlots = availability.filter((s) => s.available > 0);

  const confirmedEventDate = confirmedBooking?.event_date || event?.event_date;
  const confirmedEventName = confirmedBooking?.event_name || event?.name;

  // — RENDER —

  if (step === 'loading') {
    return (
      <PageShell>
        <div className="flex flex-col items-center justify-center py-20">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
          <p className="mt-4 text-muted-foreground text-sm">Loading availability…</p>
        </div>
      </PageShell>
    );
  }

  if (step === 'error') {
    return (
      <PageShell>
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <AlertCircle className="w-12 h-12 text-destructive mb-4" />
          <h2 className="text-xl font-bold text-foreground mb-2">Booking Unavailable</h2>
          <p className="text-muted-foreground">{errorMessage}</p>
        </div>
      </PageShell>
    );
  }

  if (step === 'payment_cancelled') {
    return (
      <PageShell>
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <AlertCircle className="w-12 h-12 text-muted-foreground mb-4" />
          <h2 className="text-xl font-bold text-foreground mb-2">Payment Cancelled</h2>
          <p className="text-muted-foreground mb-6">Your payment was not completed. You can try booking again.</p>
          <Button onClick={() => setStep('details')}>Try Again</Button>
        </div>
      </PageShell>
    );
  }

  if (step === 'confirmed' && confirmedBooking) {
    const confirmedTimeslotLabel = confirmedBooking.timeslot && confirmedBooking.timeslot.includes('-')
      ? formatSlotRange(confirmedBooking.timeslot)
      : 'We’ll confirm your time by email';

    return (
      <PageShell>
        <div className="flex flex-col items-center py-12 text-center max-w-md mx-auto">
          <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-6">
            <Check className="w-8 h-8 text-primary" />
          </div>
          <h2 className="text-2xl font-bold text-foreground mb-2">You're Booked!</h2>
          <p className="text-muted-foreground mb-8">Your spot has been reserved. See you there!</p>

          {/* QR Code for Check-in */}
          <QrCheckinCode bookingId={confirmedBooking.booking_id} bookingCode={confirmedBooking.booking_code} />

          <Card className="w-full border-border mt-6">
            <CardContent className="p-6 space-y-4 text-left">
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Event</p>
                <p className="text-foreground font-semibold">{confirmedEventName}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Date</p>
                <p className="text-foreground">
                  {confirmedEventDate && format(new Date(confirmedEventDate + 'T00:00:00'), 'EEEE, MMMM d, yyyy')}
                </p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Time</p>
                <p className="text-foreground">{confirmedTimeslotLabel}</p>
                {(confirmedBooking.event_time_zone || event?.time_zone) && <p className="text-xs text-muted-foreground">{confirmedBooking.event_time_zone || event?.time_zone}</p>}
              </div>
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Experience</p>
                <p className="text-foreground">{confirmedBooking.experience}</p>
              </div>
              <div>
                <p className="text-xs text-muted-foreground uppercase tracking-wider">Guest</p>
                <p className="text-foreground">{confirmedBooking.guest_name}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </PageShell>
    );
  }

  return (
    <PageShell>
      {/* Event Header */}
      <div className="mb-20 text-center">
        <h1 className="text-3xl font-bold text-foreground mb-3">
          {isSeries ? (seriesName || event?.name) : event?.name}
        </h1>
        {!isSeries && event && (
          <div className="flex items-center justify-center gap-4 text-sm text-muted-foreground flex-wrap">
            <span className="flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4" />
              {format(new Date(event.event_date + 'T00:00:00'), 'EEE, MMM d, yyyy')}
            </span>
            <span className="flex items-center gap-1.5">
              <Clock className="w-4 h-4" />
              {formatTime12(event.start_time)} – {formatTime12(event.end_time)}
            </span>
          </div>
        )}
        {isSeries && step !== 'date' && event && (
          <div className="flex items-center justify-center gap-4 text-sm text-muted-foreground flex-wrap mt-2">
            <span className="flex items-center gap-1.5">
              <CalendarDays className="w-4 h-4" />
              {format(new Date(event.event_date + 'T00:00:00'), 'EEE, MMM d, yyyy')}
            </span>
            <span className="flex items-center gap-1.5">
              <Clock className="w-4 h-4" />
              {formatTime12(event.start_time)} – {formatTime12(event.end_time)}
            </span>
          </div>
        )}
        {event?.time_zone && <p className="mt-2 text-xs text-muted-foreground">All times in {event.time_zone}</p>}
      </div>

      {/* Stepper */}
      <div className="mb-20">
        <StepIndicator currentStep={step} singleExperience={singleExperience} hasMultipleDates={isSeries} isWaitlist={isWaitlist} />
      </div>

      {/* Step: Date Selection (multi-day only) */}
      {step === 'date' && isSeries && (
        <div className="max-w-md mx-auto">
          <h2 className="text-lg font-semibold text-foreground mb-8">Choose a Date</h2>
          <div className="space-y-3">
            {dateOptions.map((dateOpt) => {
              const totalAvailable = sumAvailableSlots(dateOpt.availability);
              const dateStr = format(new Date(dateOpt.event.event_date + 'T00:00:00'), 'EEEE, MMMM d');
              const isFull = totalAvailable === 0;
              const unconfigured = dateOpt.event.booking_configured === false;

              return (
                <button
                  key={dateOpt.event_id}
                  disabled={isFull || unconfigured}
                  onClick={() => selectDate(dateOpt)}
                  className={cn(
                    'w-full text-left p-4 rounded-md border transition-all',
                    isFull || unconfigured
                      ? 'border-border bg-muted opacity-50 cursor-not-allowed'
                      : 'border-border hover:border-primary bg-card hover:bg-secondary cursor-pointer'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="font-medium text-foreground">{dateStr}</p>
                      <p className="text-sm text-muted-foreground">
                        {formatTime12(dateOpt.event.start_time)} – {formatTime12(dateOpt.event.end_time)}
                        {dateOpt.event.time_zone && ` · ${dateOpt.event.time_zone}`}
                      </p>
                    </div>
                    <div className="text-right">
                      {unconfigured ? <Badge variant="secondary">Venue setup pending</Badge> : isFull ? (
                        <Badge variant="secondary" className="text-xs">Full</Badge>
                      ) : (
                        <p className="text-xs text-muted-foreground">{totalAvailable} slots available</p>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Step 1: Experience */}
      {step === 'experience' && (
        <div className="max-w-md mx-auto">
          <div className="flex items-center justify-between mb-8">
            <h2 className="text-lg font-semibold text-foreground">Choose Your Experience</h2>
            {isSeries && (
              <Button variant="ghost" size="sm" onClick={() => { setStep('date'); setSelectedExperience(null); setSelectedSlot(null); }}>
                <ChevronLeft className="w-4 h-4 mr-1" /> Back
              </Button>
            )}
          </div>
          <div className="space-y-4">
            {experiences.map((exp) => (
              <button
                key={exp.id}
                onClick={() => {
                  setSelectedExperience(exp);
                  if (event?.booking_mode === 'waitlist') {
                    setStep('details');
                  } else {
                    setStep('timeslot');
                  }
                }}
                className={cn(
                  'w-full text-left p-4 rounded-md border transition-all',
                  'border-border hover:border-primary bg-card hover:bg-secondary'
                )}
              >
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-medium text-foreground">{exp.name}</p>
                    <p className="text-sm text-muted-foreground">{exp.duration_minutes} min</p>
                  </div>
                  <Film className="w-5 h-5 text-muted-foreground" />
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Step 2: Timeslot */}
      {step === 'timeslot' && selectedExperience && (
        <div className="max-w-md mx-auto">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-foreground">Pick a Time</h2>
            {(!singleExperience || isSeries) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSelectedSlot(null);
                  if (singleExperience && isSeries) {
                    setStep('date');
                  } else {
                    setStep('experience');
                  }
                }}
              >
                <ChevronLeft className="w-4 h-4 mr-1" /> Back
              </Button>
            )}
          </div>
          <Badge variant="secondary" className="mb-6">{selectedExperience.name}</Badge>

          {availableSlots.length === 0 ? (
            <p className="text-muted-foreground text-center py-8">No available times remaining for this event.</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {availability.map((slot) => (
                <button
                  key={slot.timeslot}
                  disabled={slot.available <= 0}
                  onClick={() => {
                    setSelectedSlot(slot.timeslot);
                    setStep('details');
                  }}
                  className={cn(
                    'p-3 rounded-md border text-center transition-all text-sm',
                    clampAvailableSlots(slot.available) <= 0
                      ? 'border-border bg-muted text-muted-foreground opacity-50 cursor-not-allowed'
                      : 'border-border bg-card hover:border-primary hover:bg-secondary cursor-pointer'
                  )}
                >
                  <span className="font-medium text-foreground">{formatSlotTime(slot.timeslot)}</span>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {clampAvailableSlots(slot.available) > 0 ? `${clampAvailableSlots(slot.available)} left` : 'Full'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Step 3: Details */}
      {(step === 'details' || step === 'confirming') && selectedExperience && (isWaitlist || selectedSlot) && (
        <div className="max-w-md mx-auto">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-lg font-semibold text-foreground">Your Details</h2>
            <Button variant="ghost" size="sm" onClick={() => {
              if (isWaitlist) {
                if (singleExperience && isSeries) {
                  setStep('date');
                } else if (singleExperience) {
                  // Can't go back further
                } else {
                  setStep('experience');
                }
              } else {
                setStep('timeslot');
              }
            }}>
              <ChevronLeft className="w-4 h-4 mr-1" /> Back
            </Button>
          </div>

          <div className="flex gap-2 mb-8 flex-wrap">
            {isSeries && event && (
              <Badge variant="outline">
                {format(new Date(event.event_date + 'T00:00:00'), 'MMM d')}
              </Badge>
            )}
            <Badge variant="secondary">{selectedExperience.name}</Badge>
            {isWaitlist ? (
              <Badge variant="outline">Next available slot</Badge>
            ) : selectedSlot ? (
              <Badge variant="outline">{formatSlotRange(selectedSlot)}</Badge>
            ) : null}
          </div>

          <div className="space-y-6">
            <div>
              <Label htmlFor="guest_name">Name</Label>
              <Input
                id="guest_name"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Your full name"
                maxLength={100}
                disabled={step === 'confirming'}
              />
              {formErrors.guest_name && <p className="text-sm text-destructive mt-1">{formErrors.guest_name}</p>}
            </div>
            <div>
              <Label htmlFor="guest_email">Email</Label>
              <Input
                id="guest_email"
                type="email"
                value={guestEmail}
                onChange={(e) => setGuestEmail(e.target.value)}
                placeholder="you@example.com"
                maxLength={255}
                disabled={step === 'confirming'}
              />
              {formErrors.guest_email && <p className="text-sm text-destructive mt-1">{formErrors.guest_email}</p>}
            </div>

            {/* Who is participating? */}
            <div className="space-y-3">
              <Label className="text-sm font-medium">Who is participating?</Label>
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={!isMinor ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => { setIsMinor(false); setGuardianConsent(false); }}
                  disabled={step === 'confirming'}
                  className="flex-1"
                >
                  Adult (18+)
                </Button>
                <Button
                  type="button"
                  variant={isMinor ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setIsMinor(true)}
                  disabled={step === 'confirming'}
                  className="flex-1"
                >
                  Minor (under 18)
                </Button>
              </div>
            </div>

            {/* Consent section */}
            <div className="rounded-md border border-border bg-muted/30 p-4 space-y-3">
              <Collapsible>
                <CollapsibleTrigger className="flex items-center justify-between w-full group">
                  <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Consent & Liability Release</p>
                  <ChevronDown className="w-4 h-4 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
                </CollapsibleTrigger>
                <CollapsibleContent className="pt-3">
                  <div className="max-h-48 overflow-y-auto text-xs text-muted-foreground leading-relaxed space-y-3 pr-2">
                    {consentSections.map((section, i) => (
                      <div key={i}>
                        <p><strong className="text-foreground">{section.title}</strong></p>
                        {section.body.split('\n').map((paragraph, j) => (
                          <p key={j}>{paragraph}</p>
                        ))}
                      </div>
                    ))}
                  </div>
                </CollapsibleContent>
              </Collapsible>
              <div className="flex items-start space-x-3 pt-2 border-t border-border">
                <Checkbox
                  id="terms"
                  checked={agreedToTerms}
                  onCheckedChange={(checked) => {
                    setAgreedToTerms(checked === true);
                    if (checked) setFormErrors((prev) => { const { terms, ...rest } = prev; return rest; });
                  }}
                  disabled={step === 'confirming'}
                />
                <Label htmlFor="terms" className="text-sm leading-snug cursor-pointer">
                  {isMinor ? consentMinorLabel : consentAdultLabel}
                </Label>
              </div>
            </div>
            {formErrors.terms && <p className="text-sm text-destructive">{formErrors.terms}</p>}
            {formErrors.guardian && <p className="text-sm text-destructive">{formErrors.guardian}</p>}

            {formErrors.form && (
              <div className="p-3 rounded-md border border-destructive/50 bg-destructive/10 text-destructive text-sm">
                {formErrors.form}
              </div>
            )}

            <Button className="w-full" onClick={handleBook} disabled={step === 'confirming'}>
              {step === 'confirming' ? (
                <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> {event?.requires_prepayment ? 'Redirecting to payment…' : 'Booking…'}</>
              ) : event?.requires_prepayment && (event?.default_ticket_price ?? 0) > 0 ? (
                `Pay €${(event.default_ticket_price ?? 0).toFixed(2)} & Book`
              ) : (
                'Confirm Booking'
              )}
            </Button>
          </div>
        </div>
      )}
    </PageShell>
  );
}

function PageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-background">
      <Helmet>
        <title>Book Your VR Experience — Poetics Pods</title>
        <meta name="description" content="Reserve your timeslot for an immersive VR experience at Poetics Pods. Pick a date, choose your show, and confirm in seconds." />
        <link rel="canonical" href="/book" />
        <meta property="og:title" content="Book Your VR Experience — Poetics Pods" />
        <meta property="og:description" content="Reserve your timeslot for an immersive VR experience at Poetics Pods." />
        <meta property="og:url" content="/book" />
        <meta property="og:type" content="website" />
        <meta name="robots" content="noindex" />
      </Helmet>
      <main className="max-w-2xl mx-auto px-4 py-8">
        <div className="text-center mb-14">
          <img src={poeticsLogoWhite} alt="Poetics" className="h-4 mx-auto" />
        </div>
        {children}
        <p className="text-center text-xs text-muted-foreground mt-12">Powered by Poetics</p>
      </main>
    </div>
  );
}
