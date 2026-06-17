import { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from '@/lib/utils';

interface VirtualizedPodGridProps<T> {
  items: T[];
  getKey: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
  /** 'compact' = single-column rows, 'comfortable' = responsive 1/2/3 columns. */
  density: 'compact' | 'comfortable';
  className?: string;
}

/**
 * Renders a large list of pods without growing page height: the list scrolls in
 * its own bounded container and only the visible rows are mounted (windowing).
 * Row heights are measured dynamically so expandable cards still work.
 */
export function VirtualizedPodGrid<T>({
  items, getKey, renderItem, density, className,
}: VirtualizedPodGridProps<T>) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(density === 'compact' ? 1 : 3);

  // Responsive column count based on the scroll container width.
  useEffect(() => {
    if (density === 'compact') { setColumns(1); return; }
    const el = scrollRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      setColumns(w < 768 ? 1 : w < 1280 ? 2 : 3);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [density]);

  const gap = density === 'compact' ? 6 : 16;
  const estimate = density === 'compact' ? 56 : 380;
  const rowCount = Math.ceil(items.length / columns);

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimate + gap,
    overscan: 6,
  });

  // Re-measure when the column layout changes.
  useEffect(() => { virtualizer.measure(); }, [columns, virtualizer]);

  const virtualRows = virtualizer.getVirtualItems();

  return (
    <div ref={scrollRef} className={cn('overflow-auto', className)}>
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
        {virtualRows.map((vRow) => {
          const start = vRow.index * columns;
          const rowItems = items.slice(start, start + columns);
          return (
            <div
              key={vRow.key}
              data-index={vRow.index}
              ref={virtualizer.measureElement}
              style={{ position: 'absolute', top: 0, left: 0, width: '100%', transform: `translateY(${vRow.start}px)` }}
            >
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                  gap: `${gap}px`,
                  paddingBottom: `${gap}px`,
                }}
              >
                {rowItems.map((item) => (
                  <div key={getKey(item)} className="min-w-0">{renderItem(item)}</div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
