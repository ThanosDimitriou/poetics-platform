import { useState, useMemo, useEffect } from 'react';
import { Pod } from '@/types/pod';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

interface PodMultiSelectProps {
  pods: Pod[];
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
}

export function PodMultiSelect({
  pods,
  selectedIds,
  onSelectionChange,
}: PodMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const sortedPods = useMemo(() => [...pods].sort((a, b) => a.sort_order - b.sort_order), [pods]);

  // Internal checked set — [] from parent means "all"
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => {
    if (selectedIds.length === 0) return new Set(sortedPods.map(p => p.id));
    return new Set(selectedIds);
  });

  // Sync when pods list changes (e.g. async load)
  useEffect(() => {
    if (selectedIds.length === 0) {
      setCheckedIds(new Set(sortedPods.map(p => p.id)));
    }
  }, [sortedPods, selectedIds.length]);

  const emitChange = (newChecked: Set<string>) => {
    setCheckedIds(newChecked);
    // All checked → parent convention []
    if (newChecked.size >= sortedPods.length) {
      onSelectionChange([]);
    } else {
      onSelectionChange(Array.from(newChecked));
    }
  };

  const allChecked = checkedIds.size >= sortedPods.length;
  const noneChecked = checkedIds.size === 0;

  const filtered = useMemo(() => {
    if (!search.trim()) return sortedPods;
    const q = search.toLowerCase();
    return sortedPods.filter(p => p.name.toLowerCase().includes(q));
  }, [sortedPods, search]);

  const togglePod = (id: string) => {
    const next = new Set(checkedIds);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    emitChange(next);
  };

  const toggleAll = () => {
    if (allChecked) {
      emitChange(new Set());
    } else {
      emitChange(new Set(sortedPods.map(p => p.id)));
    }
    setSearch('');
  };

  const getDisplayText = () => {
    if (allChecked) return `All ${sortedPods.length} Pods`;
    if (noneChecked) return 'No pods selected';
    if (checkedIds.size === 1) {
      const id = Array.from(checkedIds)[0];
      const pod = sortedPods.find(p => p.id === id);
      return pod?.name || '1 selected';
    }
    return `${checkedIds.size} of ${sortedPods.length} pods selected`;
  };

  return (
    <div className="space-y-2">
      <Label className="text-foreground">Available Pods</Label>
      <Popover open={open} onOpenChange={(o) => { setOpen(o); if (!o) setSearch(''); }}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className={cn(
              'w-full justify-between bg-card border-border font-normal',
              allChecked && 'text-muted-foreground'
            )}
          >
            <span className="truncate">{getDisplayText()}</span>
            <ChevronDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[--radix-popover-trigger-width] p-0 flex flex-col max-h-[min(320px,var(--radix-popover-content-available-height))]"
          align="start"
          collisionPadding={8}
        >
          {sortedPods.length > 5 && (
            <div className="flex items-center border-b border-border px-3 shrink-0">
              <Search className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search pods..."
                className="border-0 bg-transparent shadow-none focus-visible:ring-0 h-9 px-0 text-sm"
              />
            </div>
          )}

          {!search.trim() && (
            <div className="flex items-center px-3 py-1.5 border-b border-border shrink-0">
              <Button
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={toggleAll}
              >
                {allChecked ? 'Deselect All' : 'Select All'}
              </Button>
            </div>
          )}

          <ScrollArea className="flex-1 min-h-0">
            <div className="p-1">
              {filtered.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">No pods found.</p>
              )}
              {filtered.map((pod, index) => {
                const isChecked = checkedIds.has(pod.id);
                return (
                  <div
                    key={pod.id}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-md cursor-pointer hover:bg-muted/50"
                    onClick={() => togglePod(pod.id)}
                  >
                    <Checkbox checked={isChecked} onCheckedChange={() => togglePod(pod.id)} />
                    <span className="text-sm text-foreground truncate flex-1">{pod.name}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      #{index + 1}
                    </span>
                  </div>
                );
              })}
            </div>
          </ScrollArea>
        </PopoverContent>
      </Popover>
      <p className="text-xs text-muted-foreground">
        {allChecked
          ? 'All pods will be available for this event'
          : noneChecked
            ? 'No pods selected — all will be available by default'
            : `${checkedIds.size} pod${checkedIds.size !== 1 ? 's' : ''} will be available`}
      </p>
    </div>
  );
}
