import { useCommandOutcome } from '@/hooks/useCommandOutcomes';
import { cn } from '@/lib/utils';

export function CommandOutcomeStatus({ deviceId, className }: { deviceId?: string | null; className?: string }) {
  const outcome = useCommandOutcome(deviceId);
  if (!outcome) return null;
  return <p role="status" className={cn('text-xs break-words', outcome.failed ? 'text-destructive' : 'text-muted-foreground', className)}>{outcome.label}</p>;
}
