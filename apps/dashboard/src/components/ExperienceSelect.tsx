import { useState } from 'react';
import { Check, ChevronsUpDown, Plus } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Experience, ExperienceInput } from '@/hooks/useExperiences';
import { useToast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';

interface ExperienceSelectProps {
  value: string;
  onChange: (value: string) => void;
  experiences: Experience[];
  onAddExperience: (input: ExperienceInput) => Promise<Experience>;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export function ExperienceSelect({
  value,
  onChange,
  experiences,
  onAddExperience,
}: ExperienceSelectProps) {
  const [open, setOpen] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [newExperience, setNewExperience] = useState('');
  const [isAdding, setIsAdding] = useState(false);
  const { toast } = useToast();

  const handleAddExperience = async () => {
    if (!newExperience.trim()) return;

    setIsAdding(true);
    try {
      const added = await onAddExperience({ name: newExperience.trim() });
      onChange(added.name);
      setDialogOpen(false);
      setNewExperience('');
      toast({
        title: 'Experience added',
        description: `"${added.name}" has been added to the list.`,
      });
    } catch (error: unknown) {
      toast({
        title: 'Error adding experience',
        description: getErrorMessage(error, 'Failed to add experience'),
        variant: 'destructive',
      });
    } finally {
      setIsAdding(false);
    }
  };

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full justify-between touch-target bg-card border-border text-foreground"
          >
            {value || 'Select experience...'}
            <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-full p-0 bg-popover border-border z-50" align="start">
          <Command className="bg-popover">
            <CommandInput placeholder="Search experience..." className="text-foreground" />
            <CommandList>
              <CommandEmpty>No experience found.</CommandEmpty>
              <CommandGroup>
                {experiences.map((exp) => (
                  <CommandItem
                    key={exp.id}
                    value={exp.name}
                    onSelect={(currentValue) => {
                      onChange(currentValue === value ? '' : currentValue);
                      setOpen(false);
                    }}
                    className="text-foreground"
                  >
                    <Check
                      className={cn(
                        'mr-2 h-4 w-4',
                        value === exp.name ? 'opacity-100' : 'opacity-0'
                      )}
                    />
                    <span className="flex-1">{exp.name}</span>
                    {exp.duration_minutes > 0 && (
                      <span className="text-xs text-muted-foreground ml-2">
                        {exp.duration_minutes}m{exp.duration_seconds > 0 ? ` ${exp.duration_seconds}s` : ''}
                      </span>
                    )}
                    {exp.interactive && (
                      <Badge variant="secondary" className="text-[10px] ml-1 px-1 py-0">Int</Badge>
                    )}
                  </CommandItem>
                ))}
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup>
                <CommandItem
                  onSelect={() => {
                    setOpen(false);
                    setDialogOpen(true);
                  }}
                  className="text-primary"
                >
                  <Plus className="mr-2 h-4 w-4" />
                  Add new experience...
                </CommandItem>
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-background border-border">
          <DialogHeader>
            <DialogTitle className="text-foreground">Add New Experience</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="new-experience" className="text-foreground">
                Experience Name
              </Label>
              <Input
                id="new-experience"
                value={newExperience}
                onChange={(e) => setNewExperience(e.target.value)}
                placeholder="Enter experience name"
                className="bg-card border-border text-foreground"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddExperience();
                  }
                }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => setDialogOpen(false)}
              className="border-border"
            >
              Cancel
            </Button>
            <Button
              onClick={handleAddExperience}
              disabled={!newExperience.trim() || isAdding}
              className="bg-primary text-primary-foreground"
            >
              {isAdding ? 'Adding...' : 'Add Experience'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
