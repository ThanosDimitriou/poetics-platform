import { useState, useCallback, useEffect, useRef } from 'react';
import { Html5Qrcode } from 'html5-qrcode';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { CheckCircle2, AlertCircle, UserCheck, Clock, Film, Monitor, Loader2, KeyRound, ScanLine, ScanText } from 'lucide-react';
import { useOfflineScope } from '@/hooks/useOfflineScope';
import { checkinPinOffline, markCachedCheckin, verifyPinOffline } from '@/lib/offlineQueue';
import { checkinBooking, type CheckinResult } from '@/lib/offlineSync';
import { isNetworkFailure } from '@/lib/networkFailure';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface QrScannerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type ScanState = 'idle' | 'loading' | 'success' | 'already' | 'error';
type InputMode = 'scan' | 'manual';

/** Parse a scanned QR string. Supports:
 *  - poetics-booking:{booking_id}
 *  - 6-digit numeric booking code (standalone) */
function parseScannedData(raw: string): { booking_id?: string; booking_code?: string } | null {
  const trimmed = raw.trim();
  // Format: poetics-booking:<uuid>
  const bookingMatch = trimmed.match(/^poetics-booking:(.+)$/);
  if (bookingMatch) {
    return { booking_id: bookingMatch[1] };
  }
  // Plain 6-digit code
  const codeMatch = trimmed.match(/^(\d{6})$/);
  if (codeMatch) {
    return { booking_code: codeMatch[1] };
  }
  // Try to extract any 6-digit substring
  const digits = trimmed.replace(/\D/g, '');
  if (digits.length === 6) {
    return { booking_code: digits };
  }
  return null;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export function QrScannerDialog({ open, onOpenChange }: QrScannerDialogProps) {
  const scope = useOfflineScope();
  const checkinInFlight = useRef(false);
  const [scanState, setScanState] = useState<ScanState>('idle');
  const [result, setResult] = useState<CheckinResult | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [bookingCode, setBookingCode] = useState('');
  const [inputMode, setInputMode] = useState<InputMode>('scan');
  const [cameraError, setCameraError] = useState('');
  const [cameraState, setCameraState] = useState<'starting' | 'running' | 'error'>('starting');
  const [resetKey, setResetKey] = useState(0);

  const scannerRef = useRef<Html5Qrcode | null>(null);
  const scannerDivId = 'qr-scanner-viewport';

  const resetState = useCallback(() => {
    setScanState('idle');
    setResult(null);
    setErrorMsg('');
    setBookingCode('');
    setCameraError('');
    setCameraState('starting');
    setResetKey(k => k + 1);
  }, []);

  const handleOpenChange = useCallback((nextOpen: boolean) => {
    if (!nextOpen) {
      resetState();
    }
    onOpenChange(nextOpen);
  }, [onOpenChange, resetState]);

  const handleCheckinWithData = useCallback(async (parsed: { booking_id?: string; booking_code?: string }) => {
    if (checkinInFlight.current) return;
    checkinInFlight.current = true;
    setScanState('loading');
    setErrorMsg('');

    try {
      if (!scope) throw new Error('Select an organization and sign in to check in guests.');
      const saveCachedCheckin = async () => {
        const input = parsed.booking_id ? `poetics-booking:${parsed.booking_id}` : parsed.booking_code!;
        const verified = verifyPinOffline(scope, input);
        if (!verified.valid) throw new Error(verified.reason);
        const record = await checkinPinOffline(scope, input);
        if (!record) throw new Error('Pass could not be checked in on this station.');
        setResult({ success: true, already_checked_in: false, offline: true, booking: {
          id: record.bookingId, booking_code: record.pin, guest_name: record.guestName,
          timeslot: record.timeslot || '', experience: record.experienceName || '', pod: '',
          event_name: record.eventName || '', event_date: record.eventDate || '', checked_in_at: new Date().toISOString(),
        } });
        setScanState('success');
        toast.success('Check-in saved on this station. Pending server confirmation.');
      };
      if (!navigator.onLine) { await saveCachedCheckin(); return; }
      let checkinData: CheckinResult;
      try {
        checkinData = await checkinBooking(scope, parsed);
      } catch (error) {
        if (!isNetworkFailure(error)) throw error;
        await saveCachedCheckin();
        return;
      }
      window.dispatchEvent(new Event('poetics:bookings_changed'));
      // Cache refresh is secondary to the acknowledged server check-in.
      try { markCachedCheckin(scope, checkinData.booking.id); } catch { /* Storage can be disabled. */ }
      setResult(checkinData);
      setScanState(checkinData.already_checked_in ? 'already' : 'success');

      if (!checkinData.already_checked_in) {
        toast.success(`${checkinData.booking.guest_name} checked in!`);
      }
    } catch (error: unknown) {
      console.error('Check-in failed:', error);
      setErrorMsg(getErrorMessage(error, 'Failed to check in'));
      setScanState('error');
    } finally {
      checkinInFlight.current = false;
    }
  }, [scope]);

  // --- Camera QR Scanner ---
  useEffect(() => {
    if (!open || inputMode !== 'scan') return;

    let active = true;
    let scanner: Html5Qrcode | null = null;

    const startScanner = async () => {
      // Wait for the DOM element to be rendered
      await new Promise(r => setTimeout(r, 150));
      if (!active || !document.getElementById(scannerDivId)) return;

      scanner = new Html5Qrcode(scannerDivId);
      scannerRef.current = scanner;

      try {
        setCameraError('');
        setCameraState('starting');
        await scanner.start(
          { facingMode: 'environment' },
          {
            fps: 10,
            qrbox: { width: 250, height: 250 },
            aspectRatio: 1,
          },
          (decodedText: string) => {
            if (!active) return;
            setCameraState('running');
            const parsed = parseScannedData(decodedText);
            if (parsed) {
              try { scanner.stop().catch(() => {}); } catch { /* ignore */ }
              if (active) {
                void handleCheckinWithData(parsed);
              }
            }
          },
          () => {
            // QR scan tick - no decoded result yet
          },
        );
        if (!active) {
          // Cleanup ran while the camera was still starting (stop() is a no-op before
          // start() settles); release the camera now that it is actually running.
          try { scanner.stop().catch(() => {}); } catch { /* ignore */ }
        }
      } catch (err: unknown) {
        if (active) {
          console.error('Camera error:', err);
          setCameraState('error');
          const message = err instanceof Error ? err.message : 'Could not access camera. Try manual entry instead.';
          setCameraError(message);
        }
      }
    };

    startScanner();

    return () => {
      active = false;
      if (scanner) {
        try { scanner.stop().catch(() => {}); } catch { /* ignore */ }
      }
      scannerRef.current = null;
    };
  }, [open, inputMode, resetKey, handleCheckinWithData]);

  const handleManualCheckin = useCallback(async () => {
    const normalizedCode = bookingCode.replace(/\D/g, '').slice(0, 6);
    if (normalizedCode.length !== 6) {
      setErrorMsg('Enter a valid 6-digit code.');
      setScanState('error');
      return;
    }
    await handleCheckinWithData({ booking_code: normalizedCode });
  }, [bookingCode, handleCheckinWithData]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-sm sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound className="w-5 h-5" />
            Guest Check-in
          </DialogTitle>
          <DialogDescription>
            {inputMode === 'scan'
              ? 'Point the camera at the guest\'s QR code.'
              : 'Enter the guest\'s 6-digit booking code from their confirmation email.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-4">
          {/* Mode toggle */}
          {scanState === 'idle' && (
            <div className="flex w-full rounded-lg bg-muted p-1">
              <button
                onClick={() => setInputMode('scan')}
                className={cn(
                  'flex-1 flex items-center justify-center gap-1.5 rounded-md py-2 text-sm font-medium transition-colors',
                  inputMode === 'scan' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <ScanLine className="w-4 h-4" /> Scan QR
              </button>
              <button
                onClick={() => setInputMode('manual')}
                className={cn(
                  'flex-1 flex items-center justify-center gap-1.5 rounded-md py-2 text-sm font-medium transition-colors',
                  inputMode === 'manual' ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <ScanText className="w-4 h-4" /> Enter Code
              </button>
            </div>
          )}

          {/* Camera scanner viewport — kept mounted (hidden) in manual mode so a still-starting
              camera is never torn out of the document mid play(), which Chromium reports as an error. */}
          {scanState === 'idle' && (
            <div className={cn('w-full space-y-3', inputMode !== 'scan' && 'hidden')}>
              {cameraError ? (
                <div className="flex flex-col items-center gap-3 py-4">
                  <div className="flex items-center gap-3 p-3 rounded-lg border border-destructive/30 bg-destructive/10 w-full">
                    <AlertCircle className="w-5 h-5 text-destructive flex-shrink-0" />
                    <p className="text-sm text-muted-foreground">{cameraError}</p>
                  </div>
                  <Button variant="outline" onClick={() => setInputMode('manual')} className="w-full">
                    <ScanText className="w-4 h-4 mr-2" /> Enter Code Manually
                  </Button>
                </div>
              ) : (
                <>
                  <div
                    id={scannerDivId}
                    className="w-full aspect-square rounded-lg overflow-hidden bg-muted"
                  />
                  {cameraState === 'starting' && (
                    <div className="flex items-center justify-center gap-2 text-sm text-muted-foreground py-2">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Starting camera…
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Manual code entry */}
          {scanState === 'idle' && inputMode === 'manual' && (
            <div className="w-full space-y-3">
              <p className="text-sm text-muted-foreground">
                Ask the guest for their 6-digit code and enter it below.
              </p>
              <Input
                placeholder="123456"
                value={bookingCode}
                onChange={(e) => setBookingCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                onKeyDown={(e) => e.key === 'Enter' && void handleManualCheckin()}
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                autoFocus
                className="text-center text-2xl font-semibold tracking-[0.4em]"
              />
              <Button onClick={() => void handleManualCheckin()} className="w-full" disabled={bookingCode.length !== 6}>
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
                    {result.offline ? 'Saved Offline — Pending Sync' : scanState === 'success' ? 'Checked In!' : 'Already Checked In'}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {result.offline ? 'Validated against this station’s cached pass. Other stations cannot see this check-in until synchronization.' : scanState === 'already'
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
