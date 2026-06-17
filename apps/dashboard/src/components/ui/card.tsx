import type { PropsWithChildren } from 'react';
import { cn } from '@/lib/utils';

export function Card({ children, className }: PropsWithChildren<{ className?: string }>) {
  return (
    <section className={cn('rounded-3xl border border-white/10 bg-black/20 p-5 backdrop-blur', className)}>
      {children}
    </section>
  );
}