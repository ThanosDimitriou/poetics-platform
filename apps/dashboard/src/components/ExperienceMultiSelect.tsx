import { useState, useMemo, useEffect } from 'react';
import { Experience } from '@/hooks/useExperiences';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';

import { Input } from '@/components/ui/input';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { ChevronDown, Search } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ExperienceMultiSelectProps {
  experiences: Experience[];
  selectedIds: string[];
  onSelectionChange: (ids: string[]) => void;
}

export function ExperienceMultiSelect({
  experiences,
  selectedIds,
  onSelectionChange,
}: ExperienceMultiSelectProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  // Internal checked set — decoupled from parent's [] = all convention
  const [checkedIds, setCheckedIds] = useState<Set<string>>(() => {
    // [] from parent means "all"
    if (selectedIds.length === 0) return new Set(experiences.map(e => e.id));
    return new Set(selectedIds);
  });

  // Sync when experiences list changes (e.g. async load)
  useEffect(() => {
    if (selectedIds.length === 0) {
      setCheckedIds(new Set(experiences.map(e => e.id)));
    }
  }, [experiences, selectedIds.length]);

  // Convert internal state → parent format and notify
  const emitChange = (newChecked: Set<string>) => {
    setCheckedIds(newChecked);
    // All checked → parent convention []
    if (newChecked.size >= experiences.length) {
      onSelectionChange([]);
    } else {
      onSelectionChange(Array.from(newChecked));
    }
  };

  const allChecked = checkedIds.size >= experiences.length;
  const noneChecked = checkedIds.size === 0;

  const filtered = useMemo(() => {
    if (!search.trim()) return experiences;
    const q = search.toLowerCase();
    return experiences.filter(e => e.name.toLowerCase().includes(q));
  }, [experiences, search]);

  const toggleExperience = (id: string) => {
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
      emitChange(new Set(experiences.map(e => e.id)));
    }
    setSearch('');
  };

  const getDisplayText = () => {
    if (allChecked) return 'All Experiences';
    if (noneChecked) return 'No experiences selected';
    if (checkedIds.size === 1) {
      const id = Array.from(checkedIds)[0];
      const exp = experiences.find(e => e.id === id);
      return exp?.name || '1 selected';
    }
    return `${checkedIds.size} experiences selected`;
  };

  return (
    <div className="space-y-2">
      <Label className="text-foreground">Available Experiences</Label>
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
          {/* Search */}
          <div className="flex items-center border-b border-border px-3 shrink-0">
            <Search className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search experiences..."
              className="border-0 bg-transparent shadow-none focus-visible:ring-0 h-9 px-0 text-sm"
            />
          </div>

          {/* Select / Deselect All */}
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

          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <div className="p-1">
              {filtered.length === 0 && (
                <p className="text-sm text-muted-foreground text-center py-4">No experiences found.</p>
              )}
              {filtered.map((exp) => {
                const totalMins = exp.duration_minutes + exp.duration_seconds / 60;
                const isChecked = checkedIds.has(exp.id);
                return (
                  <div
                    key={exp.id}
                    className="flex items-center gap-2 px-3 py-1.5 rounded-md cursor-pointer hover:bg-muted/50"
                    onClick={() => toggleExperience(exp.id)}
                  >
                    <Checkbox checked={isChecked} onCheckedChange={() => toggleExperience(exp.id)} />
                    <span className="text-sm text-foreground truncate flex-1">{exp.name}</span>
                    <span className="text-xs text-muted-foreground shrink-0">
                      {totalMins > 0 ? `${Math.round(totalMins)}min` : ''}
                    </span>
                    {exp.interactive && (
                      <Badge variant="outline" className="text-[10px] px-1 py-0 shrink-0">
                        Interactive
                      </Badge>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </PopoverContent>
      </Popover>
      <p className="text-xs text-muted-foreground">
        {allChecked
          ? 'All active experiences will be available for this event'
          : noneChecked
            ? 'No experiences selected — all will be available by default'
            : `Only ${checkedIds.size} experience${checkedIds.size !== 1 ? 's' : ''} will be available`}
      </p>
    </div>
  );
}
