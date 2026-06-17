import { useState, useEffect } from 'react';
import { Pod } from '@/types/pod';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { ExperienceSelect } from './ExperienceSelect';
import { useExperiences } from '@/hooks/useExperiences';
import { UserPlus } from 'lucide-react';

interface SetupRequestDialogProps {
  pod: Pod;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (guestName: string, experience: string, notes: string) => Promise<void>;
  initialGuestName?: string;
  initialExperience?: string;
}

export function SetupRequestDialog({
  pod,
  open,
  onOpenChange,
  onSubmit,
  initialGuestName = '',
  initialExperience,
}: SetupRequestDialogProps) {
  const [guestName, setGuestName] = useState(initialGuestName);
  const [experience, setExperience] = useState(initialExperience ?? pod.selected_experience ?? '');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { activeExperiences: experiences, addExperience } = useExperiences();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!guestName.trim()) return;

    setSubmitting(true);
    try {
      await onSubmit(guestName.trim(), experience, notes.trim());
      // Reset form
      setGuestName('');
      setExperience('');
      setNotes('');
      onOpenChange(false);
    } catch (error) {
      console.error('Failed to create setup request:', error);
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenChange = (newOpen: boolean) => {
    if (!newOpen) {
      // Reset form on close (to initial values if provided)
      setGuestName(initialGuestName);
      setExperience(initialExperience ?? pod.selected_experience ?? '');
      setNotes('');
    }
    onOpenChange(newOpen);
  };

  // Update state when initial values change (e.g., when opening from timeline)
  useEffect(() => {
    if (open) {
      setGuestName(initialGuestName);
      setExperience(initialExperience ?? pod.selected_experience ?? '');
    }
  }, [open, initialGuestName, initialExperience, pod.selected_experience]);

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-md bg-background border-border">
        <form onSubmit={handleSubmit}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-foreground">
              <UserPlus className="w-5 h-5" />
              Request Setup at {pod.name}
            </DialogTitle>
            <DialogDescription className="text-muted-foreground">
              Send a setup request to station managers for this pod.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label htmlFor="guestName" className="text-foreground">
                Guest Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="guestName"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Enter guest name"
                maxLength={100}
                className="bg-card border-border text-foreground"
                autoFocus
                required
              />
            </div>

            <div className="space-y-2">
              <Label className="text-foreground">Experience (optional)</Label>
              <ExperienceSelect
                value={experience}
                onChange={setExperience}
                experiences={experiences}
                onAddExperience={addExperience}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="notes" className="text-foreground">
                Notes (optional)
              </Label>
              <Textarea
                id="notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Special instructions for the station manager..."
                maxLength={1000}
                rows={3}
                className="bg-card border-border text-foreground resize-none"
              />
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => handleOpenChange(false)}
              className="border-border"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={!guestName.trim() || submitting}
              className="bg-primary text-primary-foreground"
            >
              {submitting ? 'Sending...' : 'Send Request'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
