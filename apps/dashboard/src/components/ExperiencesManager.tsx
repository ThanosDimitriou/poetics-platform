import { useState } from 'react';
import { useExperiences, Experience, ExperienceInput } from '@/hooks/useExperiences';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Plus, Pencil, Trash2, Loader2, Search, Filter, Check } from 'lucide-react';

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

export function ExperiencesManager() {
  const { experiences, loading, addExperience, updateExperience, deleteExperience } = useExperiences();
  const { toast } = useToast();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingExperience, setEditingExperience] = useState<Experience | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Experience | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [interactiveFilter, setInteractiveFilter] = useState<string>('all');
  const [durationFilter, setDurationFilter] = useState<string>('all');

  const filteredExperiences = experiences.filter((exp) => {
    if (searchQuery && !exp.name.toLowerCase().includes(searchQuery.toLowerCase())) return false;
    if (statusFilter !== 'all' && exp.status !== statusFilter) return false;
    if (interactiveFilter === 'interactive' && !exp.interactive) return false;
    if (interactiveFilter === 'non-interactive' && exp.interactive) return false;
    if (durationFilter !== 'all') {
      const totalMins = exp.duration_minutes + exp.duration_seconds / 60;
      if (durationFilter === 'under5' && totalMins >= 5) return false;
      if (durationFilter === '5to10' && (totalMins < 5 || totalMins > 10)) return false;
      if (durationFilter === '10to15' && (totalMins < 10 || totalMins > 15)) return false;
      if (durationFilter === '15to20' && (totalMins < 15 || totalMins > 20)) return false;
      if (durationFilter === '20to30' && (totalMins < 20 || totalMins > 30)) return false;
      if (durationFilter === 'over30' && totalMins <= 30) return false;
    }
    return true;
  });

  // Form state
  const [name, setName] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(0);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [interactive, setInteractive] = useState(false);
  const [status, setStatus] = useState<string>('active');
  const [videoFileName, setVideoFileName] = useState('');

  const resetForm = () => {
    setName('');
    setDurationMinutes(0);
    setDurationSeconds(0);
    setInteractive(false);
    setStatus('active');
    setVideoFileName('');
    setEditingExperience(null);
  };

  const openAdd = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEdit = (exp: Experience) => {
    setEditingExperience(exp);
    setName(exp.name);
    setDurationMinutes(exp.duration_minutes);
    setDurationSeconds(exp.duration_seconds);
    setInteractive(exp.interactive);
    setStatus(exp.status);
    setVideoFileName(exp.video_file_name ?? '');
    setDialogOpen(true);
  };

  const handleSave = async () => {
    if (!name.trim()) return;
    setIsSaving(true);
    try {
      const input: ExperienceInput = {
        name: name.trim(),
        duration_minutes: durationMinutes,
        duration_seconds: durationSeconds,
        interactive,
        status,
        video_file_name: videoFileName.trim() || null,
      };
      if (editingExperience) {
        await updateExperience(editingExperience.id, input);
        toast({ title: 'Experience updated' });
      } else {
        await addExperience(input);
        toast({ title: 'Experience added' });
      }
      setDialogOpen(false);
      resetForm();
    } catch (error: unknown) {
      toast({ title: 'Error', description: getErrorMessage(error, 'Could not save experience'), variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (exp: Experience) => {
    try {
      await deleteExperience(exp.id);
      toast({ title: 'Experience deleted' });
    } catch (error: unknown) {
      toast({ title: 'Error', description: getErrorMessage(error, 'Could not delete experience'), variant: 'destructive' });
    } finally {
      setDeleteTarget(null);
    }
  };

  const handleToggleStatus = async (exp: Experience, newStatus: string) => {
    try {
      await updateExperience(exp.id, { status: newStatus });
    } catch (error: unknown) {
      toast({ title: 'Error', description: getErrorMessage(error, 'Could not update experience'), variant: 'destructive' });
    }
  };

  const formatDuration = (mins: number, secs: number) => {
    if (mins === 0 && secs === 0) return '—';
    const parts: string[] = [];
    if (mins > 0) parts.push(`${mins}m`);
    if (secs > 0) parts.push(`${secs}s`);
    return parts.join(' ');
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Experiences</h1>
          <p className="text-sm text-muted-foreground">
            Manage your available experiences and their configurations
          </p>
        </div>
        <Button onClick={openAdd} size="sm">
          <Plus className="w-4 h-4 mr-2" />
          Add Experience
        </Button>
      </div>

      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search experiences..."
            className="pl-8 bg-card border-border text-foreground h-9"
          />
        </div>
        <Select value={statusFilter} onValueChange={setStatusFilter}>
          <SelectTrigger className="w-[130px] h-9 bg-card border-border">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            <SelectItem value="active">Active</SelectItem>
            <SelectItem value="inactive">Inactive</SelectItem>
          </SelectContent>
        </Select>
        <Select value={interactiveFilter} onValueChange={setInteractiveFilter}>
          <SelectTrigger className="w-[150px] h-9 bg-card border-border">
            <SelectValue placeholder="Type" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Types</SelectItem>
            <SelectItem value="interactive">Interactive</SelectItem>
            <SelectItem value="non-interactive">Non-Interactive</SelectItem>
          </SelectContent>
        </Select>
        <Select value={durationFilter} onValueChange={setDurationFilter}>
          <SelectTrigger className="w-[150px] h-9 bg-card border-border">
            <SelectValue placeholder="Duration" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Durations</SelectItem>
            <SelectItem value="under5">Under 5 min</SelectItem>
            <SelectItem value="5to10">5–10 min</SelectItem>
            <SelectItem value="10to15">10–15 min</SelectItem>
            <SelectItem value="15to20">15–20 min</SelectItem>
            <SelectItem value="20to30">20–30 min</SelectItem>
            <SelectItem value="over30">Over 30 min</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <div className="rounded-lg border border-border overflow-x-auto">
        <Table className="min-w-[600px]">
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead>Name</TableHead>
              <TableHead>Duration</TableHead>
              <TableHead>Interactive</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="w-[100px]"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredExperiences.length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="text-center py-8 text-muted-foreground">
                  {experiences.length === 0 ? 'No experiences yet. Add one to get started.' : 'No experiences match your filters.'}
                </TableCell>
              </TableRow>
            ) : (
              filteredExperiences.map((exp) => (
                <TableRow key={exp.id} className={exp.status === 'inactive' ? 'opacity-60' : ''}>
                  <TableCell className="font-medium text-foreground">{exp.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {formatDuration(exp.duration_minutes, exp.duration_seconds)}
                  </TableCell>
                  <TableCell>
                    {exp.interactive && (
                      <Check className="w-4 h-4 text-foreground" />
                    )}
                  </TableCell>
                  <TableCell>
                    <Select
                      value={exp.status}
                      onValueChange={(value) => handleToggleStatus(exp, value)}
                    >
                      <SelectTrigger className="w-[110px] h-8 bg-card border-border text-foreground text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent className="bg-popover border-border z-50">
                        <SelectItem value="active">Active</SelectItem>
                        <SelectItem value="inactive">Inactive</SelectItem>
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0" onClick={() => openEdit(exp)}>
                        <Pencil className="w-3.5 h-3.5" />
                      </Button>
                      <Button variant="ghost" size="sm" className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive" onClick={() => setDeleteTarget(exp)}>
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="bg-background border-border">
          <DialogHeader>
            <DialogTitle className="text-foreground">
              {editingExperience ? 'Edit Experience' : 'Add New Experience'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label className="text-foreground">Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Experience name"
                className="bg-card border-border text-foreground"
              />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">Estimated duration (optional)</Label>
              <div className="flex gap-2 items-center">
                <Input
                  type="number"
                  min={0}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Math.max(0, parseInt(e.target.value) || 0))}
                  className="w-20 bg-card border-border text-foreground"
                />
                <span className="text-sm text-muted-foreground">min</span>
                <Input
                  type="number"
                  min={0}
                  max={59}
                  value={durationSeconds}
                  onChange={(e) => setDurationSeconds(Math.min(59, Math.max(0, parseInt(e.target.value) || 0)))}
                  className="w-20 bg-card border-border text-foreground"
                />
                <span className="text-sm text-muted-foreground">sec</span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                Fallback estimate shown before the headset reports back. The real countdown is driven by the video file's actual length once playback starts.
              </p>
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-foreground">Interactive</Label>
              <Switch checked={interactive} onCheckedChange={setInteractive} />
            </div>
            <div className="space-y-2">
              <Label className="text-foreground">Video file name</Label>
              <Input
                value={videoFileName}
                onChange={(e) => setVideoFileName(e.target.value.slice(0, 200))}
                placeholder="ocean_dive.mp4"
                className="bg-card border-border text-foreground font-mono text-xs"
              />
              <p className="text-[11px] text-muted-foreground">
                File name of the video stored on the headset that the player app will play for this experience.
              </p>
            </div>
            <div className="flex items-center justify-between">
              <Label className="text-foreground">Active</Label>
              <Switch checked={status === 'active'} onCheckedChange={(v) => setStatus(v ? 'active' : 'inactive')} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} className="border-border">Cancel</Button>
            <Button onClick={handleSave} disabled={!name.trim() || isSaving}>
              {isSaving ? 'Saving...' : editingExperience ? 'Save Changes' : 'Add Experience'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent className="bg-background border-border">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-foreground">Delete Experience</AlertDialogTitle>
            <AlertDialogDescription>
              Are you sure you want to delete <span className="font-semibold">"{deleteTarget?.name}"</span>? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-border">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => deleteTarget && handleDelete(deleteTarget)}
            >
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
