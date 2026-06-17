import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface EventDialogSectionProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * A grouped section inside the event configuration dialogs.
 * Provides a clear header + consistent inner spacing so related
 * fields read as one contextual block.
 */
export function EventDialogSection({
  title,
  description,
  icon,
  children,
  className,
}: EventDialogSectionProps) {
  return (
    <section className={cn('space-y-3', className)}>
      <div className="space-y-0.5">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {icon}
          {title}
        </h3>
        {description && (
          <p className="text-xs text-muted-foreground/70">{description}</p>
        )}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
