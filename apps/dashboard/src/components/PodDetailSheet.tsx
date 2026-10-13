import { useState, useEffect, useRef } from 'react';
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
  SheetDescription,
} from '@/components/ui/sheet';
import { formatDistanceToNow } from 'date-fns';
import { Check, X } from 'lucide-react';
import { ExperienceSelect } from './ExperienceSelect';
import { useExperiences } from '@/hooks/useExperiences';
import { usePodDevice } from '@/hooks/usePodDevices';
import { usePodActionFeedback } from '@/hooks/usePodActionFeedback';

interface PodDetailSheetProps {
  pod: Pod | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdate: (id: string, updates: Partial<Pod>) => Promise<void>;
  operatorName: string;
  operatorMode: OperatorMode;
  canEdit?: boolean;
  setupRequests?: SetupRequest[];
}

export function PodDetailSheet({ 
  pod, 
  open, 
  onOpenChange, 
  onUpdate,
  operatorName,
  operatorMode,
  canEdit = operatorMode === 'central',
  setupRequests = []
}: PodDetailSheetProps) {
  const [experience, setExperience] = useState('');
  const [status, setStatus] = useState<PodStatus>('Inactive');
  const [notes, setNotes] = useState('');
  const [hasChanges, setHasChanges] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const draftPodId = useRef<string | null>(null);
  const feedback = usePodActionFeedback();
  const { activeExperiences: experiences, addExperience } = useExperiences();
  const device = usePodDevice(pod?.id ?? '');

  const hasSetupRequest = setupRequests.length > 0;

  useEffect(() => {
    if (pod && (draftPodId.current !== pod.id || (!dirtyRef.current && !savingRef.current))) {
      draftPodId.current = pod.id;
      setExperience(pod.selected_experience || '');
      setStatus(pod.status);
      setNotes(pod.notes || '');
      setHasChanges(false);
      dirtyRef.current = false;
    }
  }, [pod]);

  useEffect(() => {
    if (pod) {
      const changed = 
        experience !== (pod.selected_experience || '') ||
        status !== pod.status ||
        notes !== (pod.notes || '');
      setHasChanges(changed);
      dirtyRef.current = changed;
    }
  }, [experience, status, notes, pod]);

  const handleSave = async () => {
    if (!pod || savingRef.current || !canEdit || operatorMode !== 'central') return;

    // Keep safe metadata edits queueable offline: unchanged playback fields
    // must not accidentally turn a notes edit into a rejected control update.
    const updates: Partial<Pod> = { updated_by: operatorName };
    if (experience !== (pod.selected_experience || '')) updates.selected_experience = experience;
    if (status !== pod.status) updates.status = status;
    if (notes !== (pod.notes || '')) updates.notes = notes;

    savingRef.current = true;
    setSaving(true);
    const saved = await feedback(() => onUpdate(pod.id, updates));
    savingRef.current = false;
    setSaving(false);
    if (saved) {
      dirtyRef.current = false;
      onOpenChange(false);
    } else {
      // Optimistic cache updates may briefly match the draft before rollback.
      // Retain it and keep retry available when persistence ultimately rejects.
      dirtyRef.current = true;
      setHasChanges(true);
    }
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
  const isReadOnly = !canEdit || operatorMode === 'station';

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
          <SheetDescription>
            Last updated {updatedAgo}
            {pod.updated_by && ` by ${pod.updated_by}`}
          </SheetDescription>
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
                  disabled={!hasChanges || saving}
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
