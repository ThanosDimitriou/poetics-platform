import { useEffect, useState, useCallback } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useToast } from '@/hooks/use-toast';
import { Loader2, ArrowLeft, LogIn, Trash2, Save } from 'lucide-react';
import { PoeticsPodsSvg } from '@/components/PoeticsPodsSvg';
import { TeamManagement } from '@/components/settings/TeamManagement';
import { useAuth } from '@/hooks/useAuth';

interface Organization {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

interface Stats {
  members: number;
  pendingInvites: number;
  pods: number;
  events: number;
  bookings: number;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
}

export default function PlatformOrgPage() {
  const { orgId } = useParams<{ orgId: string }>();
  const navigate = useNavigate();
  const { toast } = useToast();
  const { user, selectOrganization, jumpIntoOrg, isPlatformOwner, memberships } = useAuth();

  const [org, setOrg] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [stats, setStats] = useState<Stats | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmName, setConfirmName] = useState('');
  const [deleting, setDeleting] = useState(false);

  const fetchOrg = useCallback(async () => {
    if (!orgId) return;
    const { data, error } = await supabase
      .from('organizations')
      .select('id, name, slug, created_at')
      .eq('id', orgId)
      .maybeSingle();
    if (error || !data) {
      toast({ title: 'Org not found', variant: 'destructive' });
      navigate('/platform');
      return;
    }
    setOrg(data as Organization);
    setName(data.name);

    const [m, pi, p, e, b] = await Promise.all([
      supabase.from('organization_members').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
      supabase.from('pending_invitations').select('id', { count: 'exact', head: true }).eq('organization_id', orgId).is('claimed_at', null),
      supabase.from('pods').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
      supabase.from('timeslot_events').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
      supabase.from('customer_bookings').select('id', { count: 'exact', head: true }).eq('organization_id', orgId),
    ]);
    setStats({
      members: m.count || 0,
      pendingInvites: pi.count || 0,
      pods: p.count || 0,
      events: e.count || 0,
      bookings: b.count || 0,
    });
    setLoading(false);
  }, [orgId, navigate, toast]);

  useEffect(() => { fetchOrg(); }, [fetchOrg]);

  const handleRename = async () => {
    if (!org || !name.trim() || name.trim() === org.name) return;
    setSaving(true);
    const { error } = await supabase
      .from('organizations')
      .update({ name: name.trim().slice(0, 120) })
      .eq('id', org.id);
    setSaving(false);
    if (error) {
      toast({ title: 'Rename failed', description: error.message, variant: 'destructive' });
      return;
    }
    toast({ title: 'Organization renamed' });
    fetchOrg();
  };

  const handleJumpInto = () => {
    if (!org) return;
    // Platform owners can jump into any org (including freshly created ones) —
    // the reload re-fetches all orgs and activates the selected one.
    if (isPlatformOwner) {
      jumpIntoOrg(org.id);
      return;
    }
    const isMember = memberships.some(m => m.organization_id === org.id);
    if (!isMember) {
      toast({
        title: 'Switching not available',
        description: 'Reload the page first so your platform memberships refresh.',
        variant: 'destructive',
      });
      return;
    }
    selectOrganization(org.id);
  };

  const handleDelete = async () => {
    if (!org) return;
    if (confirmName.trim() !== org.name) {
      toast({ title: `Type "${org.name}" to confirm`, variant: 'destructive' });
      return;
    }
    setDeleting(true);
    try {
      const { error } = await supabase.functions.invoke('platform-delete-org', {
        body: { organization_id: org.id, confirm_name: confirmName.trim() },
      });
      if (error) throw error;
      toast({ title: 'Organization deleted', description: `${org.name} and all its data removed.` });
      navigate('/platform');
    } catch (error: unknown) {
      toast({ title: 'Delete failed', description: getErrorMessage(error, 'Could not delete organization'), variant: 'destructive' });
      setDeleting(false);
    }
  };

  if (loading || !org) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const StatCard = ({ label, value }: { label: string; value: number }) => (
    <div className="border border-border rounded-xl bg-card px-4 py-3">
      <div className="text-2xl font-medium text-foreground">{value}</div>
      <div className="text-xs text-muted-foreground mt-0.5">{label}</div>
    </div>
  );

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border px-4 md:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <PoeticsPodsSvg className="h-4" />
          <span className="text-xs text-muted-foreground">Platform · {org.name}</span>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/platform"><ArrowLeft className="w-4 h-4 mr-2" />Back</Link>
        </Button>
      </header>

      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-8">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-medium text-foreground">{org.name}</h1>
            <p className="text-sm text-muted-foreground mt-1">{org.slug} · created {new Date(org.created_at).toLocaleDateString()}</p>
          </div>
          <Button onClick={handleJumpInto}>
            <LogIn className="w-4 h-4 mr-2" />Jump into org
          </Button>
        </div>

        {stats && (
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <StatCard label="Members" value={stats.members} />
            <StatCard label="Pending invites" value={stats.pendingInvites} />
            <StatCard label="Pods" value={stats.pods} />
            <StatCard label="Events" value={stats.events} />
            <StatCard label="Bookings" value={stats.bookings} />
          </div>
        )}

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-foreground">Organization details</h2>
          <div className="border border-border rounded-xl p-4 bg-card space-y-3 max-w-md">
            <div className="space-y-1.5">
              <Label className="text-xs">Name</Label>
              <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </div>
            <Button size="sm" onClick={handleRename} disabled={saving || !name.trim() || name.trim() === org.name}>
              {saving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
              Save
            </Button>
          </div>
        </section>

        {user && (
          <section className="space-y-3">
            <h2 className="text-base font-semibold text-foreground">Members & invites</h2>
            <TeamManagement organizationId={org.id} currentUserId={user.id} />
          </section>
        )}

        <section className="space-y-3">
          <h2 className="text-base font-semibold text-destructive">Danger zone</h2>
          <div className="border border-destructive/40 rounded-xl p-4 bg-destructive/5 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <div className="text-sm font-medium text-foreground">Delete this organization</div>
              <p className="text-xs text-muted-foreground mt-1">
                Permanently removes the org and all its pods, events, bookings, members and invites. This cannot be undone.
              </p>
            </div>
            <Button variant="destructive" onClick={() => { setConfirmName(''); setConfirmOpen(true); }}>
              <Trash2 className="w-4 h-4 mr-2" />Delete org
            </Button>
          </div>
        </section>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {org.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This deletes the organization and all of its data ({stats?.pods || 0} pods, {stats?.events || 0} events,
              {' '}{stats?.bookings || 0} bookings, {stats?.members || 0} members). This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label className="text-xs">Type <span className="font-mono text-foreground">{org.name}</span> to confirm</Label>
            <Input
              value={confirmName}
              onChange={(e) => setConfirmName(e.target.value)}
              maxLength={120}
              placeholder={org.name}
              autoFocus
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); handleDelete(); }}
              disabled={deleting || confirmName.trim() !== org.name}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Trash2 className="w-4 h-4 mr-2" />}
              Delete permanently
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
