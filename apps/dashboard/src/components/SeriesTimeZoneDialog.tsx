import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { EventSeries } from '@/hooks/useEvents';
import { normalizeEventTimeZone } from '@/lib/eventTimeZone';
import { EventTimeZoneField } from './EventTimeZoneField';

export function SeriesTimeZoneDialog({ series, onClose, onSave }: {
  series: EventSeries | null;
  onClose: () => void;
  onSave: (seriesId: string, timeZone: string) => Promise<void>;
}) {
  const [timeZone, setTimeZone] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const firstZone = series?.events[0]?.time_zone ?? null;
  const mixed = Boolean(series?.events.some(event => (event.time_zone ?? null) !== firstZone));
  useEffect(() => {
    setTimeZone(mixed ? '' : firstZone ?? '');
    setError('');
  }, [series?.id, firstZone, mixed]);

  const save = async () => {
    const zone = normalizeEventTimeZone(timeZone);
    if (!series || !zone) return;
    setSaving(true);
    setError('');
    try {
      await onSave(series.id, zone);
      onClose();
    } catch {
      setError('Could not save the series time zone. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(series)} onOpenChange={open => { if (!open && !saving) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Series venue time zone</DialogTitle>
          <DialogDescription>
            Apply the venue time zone to all {series?.events.length} days of {series?.name}.
            Scheduled dates and clock times stay the same; their corresponding instants change.
          </DialogDescription>
        </DialogHeader>
        {mixed && <p className="text-sm text-muted-foreground">The days have different or unconfigured zones. Choose explicitly to replace them for the entire series. Days without a zone cannot accept public bookings.</p>}
        <EventTimeZoneField value={timeZone} onChange={setTimeZone} showUnconfiguredWarning={!mixed} />
        {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
        <DialogFooter>
          <Button variant="outline" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button disabled={saving || !normalizeEventTimeZone(timeZone)} onClick={save}>
            {saving ? 'Saving...' : 'Apply to All Days'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
