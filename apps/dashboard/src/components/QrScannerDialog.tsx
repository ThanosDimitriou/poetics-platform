import { useState, useCallback } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { CheckCircle2, AlertCircle, UserCheck, Clock, Film, Monitor, Loader2, KeyRound } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface QrScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

interface CheckinResult {
  success: boolean;
  already_checked_in: boolean;
  booking: {
    id: string;
    booking_code: string;
    guest_name: string;
    timeslot: string;
    experience: string;
    pod: string;
    event_name: string;
    event_date: string;
    checked_in_at: string;
  };
}

type ScanState = 'idle' | 'loading' | 'success' | 'already' | 'error';

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export function QrScannerDialog({ open, onOpenChange }: QrScannerDialogProps) {
  const [scanState, setScanState] = useState<ScanState>('idle');
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [bookingCode, setBookingCode] = useState('');

  const resetState = useCallback(() => {
    setScanState('idle');
    setResult(null);
    setErrorMsg('');
    setBookingCode('');
  }, []);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) resetState();
    onOpenChange(nextOpen);
  }, [onOpenChange, resetState]);

  const handleCheckin = useCallback(async () => {
    const normalizedCode = bookingCode.replace(/\D/g, '').slice(0, 6);
    if (normalizedCode.length !== 6) {
      setErrorMsg('Enter a valid 6-digit code.');
      setScanState('error');
      return;
    }

    setScanState('loading');
    setErrorMsg('');

    try {
      const { data: sessionData } = await supabase.auth.getSession();
      const accessToken = sessionData?.session?.access_token;

      if (!accessToken) {
        throw new Error('You must be logged in to check in guests.');
      }

      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
      const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

      const response = await fetch(`${supabaseUrl}/functions/v1/checkin-booking`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${accessToken}`,
          'apikey': anonKey,
        },
        body: JSON.stringify({ booking_code: normalizedCode }),
      });

      if (!response.ok) {
        const errBody = await response.json().catch(() => ({}));
        throw new Error(errBody?.error || `Check-in failed (${response.status})`);
      }

      const checkinData = (await response.json()) as CheckinResult;
      setResult(checkinData);
      setScanState(checkinData.already_checked_in ? 'already' : 'success');

      if (!checkinData.already_checked_in) {
        toast.success(`${checkinData.booking.guest_name} checked in!`);
      }
    } catch (error: unknown) {
      console.error('Check-in failed:', error);
      setErrorMsg(getErrorMessage(error, 'Failed to check in'));
      setScanState('error');
    }
  }, [bookingCode]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="w-5 h-5" />
            Guest Check-in
          </DialogTitle>
          <DialogDescription>Enter the guest&apos;s 6-digit booking code from their confirmation email.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4">
          {scanState === 'idle' && (
            <div className="w-full space-y-3">
              <p className="text-sm text-muted-foreground">
                Ask the guest for their 6-digit code and enter it below.
              </p>
              <Input
                placeholder="123456"
                value={bookingCode}
                onChange={(e) => setBookingCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => e.key === 'Enter' && void handleCheckin()}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoFocus
                className="text-center text-2xl font-semibold tracking-[0.4em]"
              />
              <Button onClick={() => void handleCheckin()} className="w-full" disabled={bookingCode.length !== 6}>
                <UserCheck className="w-4 h-4 mr-2" /> Check In
              </Button>
            </div>
          )}

          {scanState === 'loading' && (
            <div className="flex flex-col items-center gap-3 py-8">
              <Loader2 className="w-10 h-10 animate-spin text-primary" />
              <p className="text-sm text-muted-foreground">Checking in…</p>
            </div>
          )}

          {(scanState === 'success' || scanState === 'already') && result && (
            <div className="w-full space-y-4">
              <div className={cn(
                'flex items-center gap-3 p-4 rounded-lg border',
                scanState === 'success'
                  ? 'border-primary/30 bg-primary/10'
                  : 'border-accent/30 bg-accent/10'
              )}>
                {scanState === 'success' ? (
                  <CheckCircle2 className="w-8 h-8 text-primary flex-shrink-0" />
                ) : (
                  <UserCheck className="w-8 h-8 text-accent flex-shrink-0" />
                )}
                <div>
                  <p className="font-semibold text-foreground">
                    {scanState === 'success' ? 'Checked In!' : 'Already Checked In'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {scanState === 'already'
                      ? `Was checked in at ${new Date(result.booking.checked_in_at).toLocaleTimeString()}`
                      : 'Guest is ready to go'}
                  </p>
                </div>
              </div>

              <div className="space-y-2 p-3 rounded-lg bg-muted/50">
                <p className="font-medium text-lg text-foreground">{result.booking.guest_name}</p>
                <Badge variant="outline" className="font-mono tracking-[0.2em]">{result.booking.booking_code}</Badge>
                <div className="flex flex-wrap gap-2">
                  <Badge variant="outline" className="gap-1">
                    <Clock className="w-3 h-3" /> {result.booking.timeslot}
                  </Badge>
                  {result.booking.experience && (
                    <Badge variant="outline" className="gap-1">
                      <Film className="w-3 h-3" /> {result.booking.experience}
                    </Badge>
                  )}
                  {result.booking.pod && (
                    <Badge variant="outline" className="gap-1">
                      <Monitor className="w-3 h-3" /> {result.booking.pod}
                    </Badge>
                  )}
                </div>
                {result.booking.event_name && (
                  <p className="text-xs text-muted-foreground">
                    {result.booking.event_name} · {result.booking.event_date}
                  </p>
                )}
              </div>

              <Button onClick={resetState} className="w-full">
                <KeyRound className="w-4 h-4 mr-2" /> Check In Another Guest
              </Button>
            </div>
          )}

          {scanState === 'error' && (
            <div className="w-full space-y-4">
              <div className="flex items-center gap-3 p-4 rounded-lg border border-destructive/30 bg-destructive/10">
                <AlertCircle className="w-8 h-8 text-destructive flex-shrink-0" />
                <div>
                  <p className="font-semibold text-foreground">Check-in Failed</p>
                  <p className="text-sm text-muted-foreground">{errorMsg}</p>
                </div>
              </div>
              <Button onClick={resetState} variant="outline" className="w-full">
                Try Again
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
