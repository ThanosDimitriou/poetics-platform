import { Skeleton } from '@/components/ui/skeleton';

export function DashboardSkeleton() {
  return (
    <div className="h-screen bg-background flex flex-col overflow-hidden">
      {/* Header skeleton */}
      <div className="sticky top-0 z-50 w-full bg-background/95 border-b border-border" style={{ paddingTop: 'max(env(safe-area-inset-top), 0.5rem)' }}>
        <div className="flex items-center justify-between h-16 px-4">
          <Skeleton className="h-8 w-32" />
          <div className="flex items-center gap-3">
            <Skeleton className="h-6 w-6 rounded-full" />
            <Skeleton className="h-8 w-20" />
            <Skeleton className="h-8 w-8 rounded" />
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        {/* Sidebar skeleton (desktop) */}
        <div className="hidden md:flex w-14 flex-shrink-0 bg-card border-r border-border flex-col items-center py-4 gap-3">
          {Array.from({ length: 5 }).map((_, i) => (
            <Skeleton key={i} className="h-8 w-8 rounded" />
          ))}
        </div>

        {/* Main content skeleton */}
        <main className="flex-1 overflow-auto p-4 md:p-6">
          {/* Event selector */}
          <div className="flex items-center gap-3 mb-6">
            <Skeleton className="h-9 w-48" />
            <Skeleton className="h-9 w-24" />
          </div>

          {/* Timeline grid skeleton */}
          <div className="space-y-3">
            {/* Header row */}
            <div className="flex gap-2 mb-4">
              <Skeleton className="h-8 w-16" />
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-8 flex-1" />
              ))}
            </div>
            {/* Timeslot rows */}
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex gap-2">
                <Skeleton className="h-12 w-16" />
                {Array.from({ length: 4 }).map((_, j) => (
                  <Skeleton key={j} className="h-12 flex-1" />
                ))}
              </div>
            ))}
          </div>
        </main>

        {/* Right sidebar skeleton (desktop) */}
        <div className="hidden md:flex w-64 flex-shrink-0 bg-card border-l border-border flex-col">
          <div className="p-4 border-b border-border">
            <Skeleton className="h-5 w-16" />
          </div>
          <div className="p-3 space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="p-2.5 rounded-lg border border-border">
                <div className="flex items-center justify-between mb-2">
                  <Skeleton className="h-4 w-20" />
                  <Skeleton className="h-4 w-4 rounded-full" />
                </div>
                <Skeleton className="h-3 w-28" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function MobileDashboardSkeleton() {
  return (
    <div className="h-screen bg-background flex flex-col overflow-hidden">
      {/* Header */}
      <div className="sticky top-0 z-50 w-full bg-background/95 border-b border-border" style={{ paddingTop: 'max(env(safe-area-inset-top), 0.5rem)' }}>
        <div className="flex items-center justify-between h-16 px-4">
          <Skeleton className="h-7 w-24" />
          <div className="flex items-center gap-2">
            <Skeleton className="h-6 w-6 rounded-full" />
            <Skeleton className="h-8 w-8 rounded" />
            <Skeleton className="h-8 w-8 rounded" />
          </div>
        </div>
      </div>

      {/* Mobile tab bar */}
      <div className="flex gap-1 px-4 pt-4 pb-2">
        {Array.from({ length: 4 }).map((_, i) => (
          <Skeleton key={i} className="h-8 w-20 rounded-md" />
        ))}
      </div>

      {/* Content */}
      <main className="flex-1 overflow-auto px-4 pb-4 space-y-3">
        <Skeleton className="h-9 w-full" />
        {Array.from({ length: 6 }).map((_, i) => (
          <Skeleton key={i} className="h-16 w-full rounded-lg" />
        ))}
      </main>
    </div>
  );
}
