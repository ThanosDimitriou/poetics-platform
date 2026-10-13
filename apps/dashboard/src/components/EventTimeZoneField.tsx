import { useId } from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { normalizeEventTimeZone } from '@/lib/eventTimeZone';

const suggestions = ['Europe/Athens', 'Europe/London', 'Europe/Paris', 'America/New_York', 'America/Los_Angeles', 'Asia/Tokyo', 'Australia/Sydney', 'UTC'];

export function EventTimeZoneField({ value, onChange, showUnconfiguredWarning = true }: {
  value: string;
  onChange: (value: string) => void;
  showUnconfiguredWarning?: boolean;
}) {
  const id = useId();
  const valid = normalizeEventTimeZone(value);
  const invalid = Boolean(value.trim()) && !valid;
  return (
    <div className="flex flex-col gap-2" data-invalid={invalid || undefined}>
      <Label htmlFor={id}>Venue time zone</Label>
      <Input
        id={id}
        value={value}
        onChange={event => onChange(event.target.value.slice(0, 100))}
        maxLength={100}
        required
        list={`${id}-zones`}
        placeholder="Select or enter an IANA time zone"
        autoComplete="off"
        aria-invalid={invalid}
        aria-describedby={`${id}-help`}
      />
      <datalist id={`${id}-zones`}>
        {suggestions.map(zone => <option key={zone} value={zone} />)}
      </datalist>
      <p id={`${id}-help`} className="text-xs text-muted-foreground">
        Use the venue’s IANA zone (for example Europe/Athens), or explicitly choose UTC.
        Event dates and times use this zone, including daylight saving changes.
      </p>
      {!valid && (invalid || showUnconfiguredWarning) && (
        <Alert variant={invalid ? 'destructive' : 'default'}>
          <AlertTitle>{invalid ? 'Invalid venue time zone' : 'Venue time zone unconfigured'}</AlertTitle>
          <AlertDescription>
            Public booking is disabled until a valid venue time zone is selected and saved.
            The operator’s browser time zone is never applied automatically.
          </AlertDescription>
        </Alert>
      )}
    </div>
  );
}
