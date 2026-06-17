import { SetupRequest } from '@/types/pod';
import { Badge } from '@/components/ui/badge';
import { UserPlus } from 'lucide-react';
import { cn } from '@/lib/utils';

interface SetupRequestBadgeProps {
  requests: SetupRequest[];
  size?: 'sm' | 'md';
}

export function SetupRequestBadge({ requests, size = 'sm' }: SetupRequestBadgeProps) {
  if (requests.length === 0) return null;

  const hasPending = requests.some(r => r.status === 'pending');
  const latestRequest = requests[0];

  return (
    <Badge
      className={cn(
        "gap-1",
        hasPending 
          ? "bg-[hsl(var(--launch-pending))] text-background border-0" 
          : "bg-primary/20 text-primary border-0",
        size === 'sm' ? "text-xs px-2 py-0.5" : "text-sm px-3 py-1"
      )}
    >
      <UserPlus className={cn(size === 'sm' ? "w-3 h-3" : "w-4 h-4")} />
      {hasPending ? 'Setup Pending' : 'Setting Up'}
    </Badge>
  );
}
