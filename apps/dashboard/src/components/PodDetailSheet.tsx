import { useState, useEffect } from 'react';
import { Pod, PodStatus, OperatorMode, SetupRequest } from '@/types/pod';
import { PodDeviceBadge } from './PodDeviceBadge';
import { SetupRequestBadge } from './SetupRequestBadge';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { formatDistanceToNow } from 'date-fns';
import { Check, X } from 'lucide-react';
import { ExperienceSelect } from './ExperienceSelect';
import { useExperiences } from '@/hooks/useExperiences';
import { usePodDevice } from '@/hooks/usePodDevices';

interface PodDetailSheetProps {
  pod: Pod | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, updates: Partial<Pod>) => void;
  operatorName: string;
  operatorMode: OperatorMode;
  setupRequests?: SetupRequest[];
}

export function PodDetailSheet({ 
  pod, 
  open, 
  onOpenChange, 
  onUpdate,
  operatorName,
  operatorMode,
  setupRequests = []
}: PodDetailSheetProps) {
  const [experience, setExperience] = useState('');
  const [status, setStatus] = useState<PodStatus>('Inactive');
  const [notes, setNotes] = useState('');
  const [hasChanges, setHasChanges] = useState(false);
  const { activeExperiences: experiences, addExperience } = useExperiences();
  const device = usePodDevice(pod?.id ?? '');

  const hasSetupRequest = setupRequests.length > 0;

  useEffect(() => {
    if (pod) {
      setExperience(pod.selected_experience || '');
      setStatus(pod.status);
      setNotes(pod.notes || '');
      setHasChanges(false);
    }
  }, [pod]);

  useEffect(() => {
    if (pod) {
      const changed = 
        experience !== (pod.selected_experience || '') ||
        status !== pod.status ||
        notes !== (pod.notes || '');
      setHasChanges(changed);
    }
  }, [experience, status, notes, pod]);

  const handleSave = () => {
    if (!pod) return;

    const updates: Partial<Pod> = {
      selected_experience: experience,
      status,
      notes,
      updated_by: operatorName
    };

    onUpdate(pod.id, updates);
    onOpenChange(false);
  };

  const handleCancel = () => {
    if (pod) {
      setExperience(pod.selected_experience || '');
      setStatus(pod.status);
      setNotes(pod.notes || '');
    }
    onOpenChange(false);
  };


  if (!pod) return null;

  const updatedAgo = formatDistanceToNow(new Date(pod.updated_at), { addSuffix: true });
  const isReadOnly = operatorMode === 'station';

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-lg bg-background border-border overflow-y-auto">
        <SheetHeader className="mb-6">
          <div className="flex items-center justify-between">
            <SheetTitle className="text-2xl font-bold text-foreground">
              {pod.name}
            </SheetTitle>
            <PodDeviceBadge info={device} />
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {hasSetupRequest && (
              <SetupRequestBadge requests={setupRequests} />
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Last updated {updatedAgo}
            {pod.updated_by && ` by ${pod.updated_by}`}
          </p>
        </SheetHeader>

        {/* Active Setup Request Info */}
        {hasSetupRequest && (
          <div className="mb-6 p-4 bg-[hsl(var(--launch-pending)/0.1)] rounded-lg border border-[hsl(var(--launch-pending)/0.3)]">
            <h4 className="font-medium text-foreground mb-2">Active Setup Request</h4>
            {setupRequests.map(req => (
              <div key={req.id} className="text-sm">
                <p className="text-foreground">Guest: <span className="font-medium">{req.guest_name}</span></p>
                {req.experience && <p className="text-muted-foreground">Experience: {req.experience}</p>}
                {req.notes && <p className="text-muted-foreground italic">"{req.notes}"</p>}
                <p className="text-xs text-muted-foreground mt-1">
                  Requested by {req.requested_by} • {req.status}
                </p>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-6">
          {isReadOnly ? (
            <>
              <div className="space-y-2">
                <Label className="text-sm font-medium text-foreground">Selected Experience</Label>
                <p className="text-sm text-muted-foreground">{pod.selected_experience || '—'}</p>
              </div>
              <div className="space-y-2">
                <Label className="text-sm font-medium text-foreground">Headset</Label>
                <div><PodDeviceBadge info={device} /></div>
              </div>
              {pod.notes && (
                <div className="space-y-2">
                  <Label className="text-sm font-medium text-foreground">Notes</Label>
                  <p className="text-sm text-muted-foreground whitespace-pre-wrap">{pod.notes}</p>
                </div>
              )}
              <div className="pt-4">
                <Button
                  variant="outline"
                  onClick={() => onOpenChange(false)}
                  className="w-full touch-target border-border text-foreground hover:bg-secondary"
                >
                  <X className="w-4 h-4 mr-2" />
                  Close
                </Button>
              </div>
            </>
          ) : (
            <>
              <div className="space-y-2">
                <Label htmlFor="experience" className="text-sm font-medium text-foreground">
                  Selected Experience
                </Label>
                <ExperienceSelect
                  value={experience}
                  onChange={setExperience}
                  experiences={experiences}
                  onAddExperience={addExperience}
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="notes" className="text-sm font-medium text-foreground">
                  Notes
                </Label>
                <Textarea
                  id="notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Add notes about this pod..."
                  maxLength={1000}
                  rows={4}
                  className="bg-card border-border text-foreground placeholder:text-muted resize-none"
                />
              </div>

              <div className="flex gap-3 pt-4">
                <Button
                  variant="outline"
                  onClick={handleCancel}
                  className="flex-1 touch-target border-border text-foreground hover:bg-secondary"
                >
                  <X className="w-4 h-4 mr-2" />
                  Cancel
                </Button>
                <Button
                  onClick={handleSave}
                  disabled={!hasChanges}
                  className="flex-1 touch-target bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  <Check className="w-4 h-4 mr-2" />
                  Save Changes
                </Button>
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
