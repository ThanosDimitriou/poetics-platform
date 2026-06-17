import { cn } from '@/lib/utils';
import { PodStatus } from '@/types/pod';

interface StatusBadgeProps {
  status: PodStatus;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}

const statusConfig = {
  Active: {
    bg: 'bg-status-active/20',
    text: 'text-status-active',
    dot: 'bg-status-active',
    glow: 'status-glow-active'
  },
  Inactive: {
    bg: 'bg-status-inactive/20',
    text: 'text-status-inactive',
    dot: 'bg-status-inactive',
    glow: 'status-glow-inactive'
  },
  Error: {
    bg: 'bg-status-error/20',
    text: 'text-status-error',
    dot: 'bg-status-error',
    glow: 'status-glow-error'
  }
};

const sizeConfig = {
  sm: {
    badge: 'px-2 py-0.5 text-xs',
    dot: 'w-1.5 h-1.5'
  },
  md: {
    badge: 'px-3 py-1 text-sm',
    dot: 'w-2 h-2'
  },
  lg: {
    badge: 'px-4 py-1.5 text-base',
    dot: 'w-2.5 h-2.5'
  }
};

export function StatusBadge({ status, size = 'md', showLabel = true }: StatusBadgeProps) {
  const config = statusConfig[status];
  const sizeStyles = sizeConfig[size];

  return (
    <div
      className={cn(
        'inline-flex items-center gap-2 rounded-full font-medium',
        config.bg,
        config.text,
        sizeStyles.badge
      )}
    >
      <span 
        className={cn(
          'rounded-full animate-pulse',
          config.dot,
          config.glow,
          sizeStyles.dot
        )} 
      />
      {showLabel && status}
    </div>
  );
}
