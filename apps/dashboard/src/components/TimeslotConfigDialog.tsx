import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { TimeslotConfig } from '@/hooks/useTimeslots';
import { Trash2, Euro } from 'lucide-react';

interface TimeslotConfigDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: TimeslotConfig | null;
  onSave: (config: TimeslotConfig) => void;
  onClearAll?: () => Promise<void>;
}

export function TimeslotConfigDialog({
  open,
  onOpenChange,
  config,
  onSave,
  onClearAll,
}: TimeslotConfigDialogProps) {
  const [startTime, setStartTime] = useState(config?.startTime || '09:00');
  const [endTime, setEndTime] = useState(config?.endTime || '18:00');
  const [slotDuration, setSlotDuration] = useState(config?.slotDurationMinutes?.toString() || '30');
  const [defaultPrice, setDefaultPrice] = useState(config?.defaultTicketPrice?.toString() || '0');

  // Update local state when config changes
  useEffect(() => {
    if (config) {
      setStartTime(config.startTime);
      setEndTime(config.endTime);
      setSlotDuration(config.slotDurationMinutes.toString());
      setDefaultPrice(config.defaultTicketPrice?.toString() || '0');
    }
  }, [config]);

  const handleSave = () => {
    const duration = parseInt(slotDuration, 10);
    const price = parseFloat(defaultPrice) || 0;
    if (duration > 0 && startTime && endTime && price >= 0) {
      onSave({
        startTime,
        endTime,
        slotDurationMinutes: duration,
        defaultTicketPrice: price,
      });
      onOpenChange(false);
    }
  };

  const handleClearAll = async () => {
    if (onClearAll) {
      await onClearAll();
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-background border-border max-w-md">
        <DialogHeader>
          <DialogTitle className="text-xl font-bold text-foreground">
            Configure Timeslots
          </DialogTitle>
          <DialogDescription className="text-muted-foreground">
            Set up the event timespan and timeslot duration
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 py-4">
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="start-time" className="text-foreground">
                Start Time
              </Label>
              <Input
                id="start-time"
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="bg-card border-border text-foreground"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="end-time" className="text-foreground">
                End Time
              </Label>
              <Input
                id="end-time"
                type="time"
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
                className="bg-card border-border text-foreground"
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="slot-duration" className="text-foreground">
              Slot Duration (minutes)
            </Label>
            <Input
              id="slot-duration"
              type="number"
              min="5"
              max="120"
              step="5"
              value={slotDuration}
              onChange={(e) => setSlotDuration(e.target.value)}
              className="bg-card border-border text-foreground"
              placeholder="30"
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="default-price" className="text-foreground flex items-center gap-2">
              <Euro className="h-4 w-4" />
              Default Ticket Price
            </Label>
            <Input
              id="default-price"
              type="number"
              min="0"
              step="0.01"
              value={defaultPrice}
              onChange={(e) => setDefaultPrice(e.target.value)}
              className="bg-card border-border text-foreground"
              placeholder="0.00"
            />
            <p className="text-xs text-muted-foreground">
              Per-slot prices can override this default
            </p>
          </div>

          {onClearAll && (
            <div className="pt-4 border-t border-border">
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button
                    variant="destructive"
                    className="w-full"
                  >
                    <Trash2 className="h-4 w-4 mr-2" />
                    Clear All Reservations & Blocked Slots
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent className="bg-background border-border">
                  <AlertDialogHeader>
                    <AlertDialogTitle>Clear All Data?</AlertDialogTitle>
                    <AlertDialogDescription>
                      This will permanently delete all reservations, assignments, and blocked slots. This action cannot be undone.
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
                    <AlertDialogAction
                      onClick={handleClearAll}
                      className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
                    >
                      Clear All
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="border-border text-foreground"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSave}
            className="bg-primary text-primary-foreground hover:bg-primary/90"
          >
            Apply
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
