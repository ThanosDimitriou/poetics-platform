import { useEffect, useState, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { supabase } from '@/integrations/supabase/client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from '@/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Loader2, ArrowLeft, Building2, Inbox, Check, X, Plus, LogIn, ArrowRight } from 'lucide-react';
import { PoeticsPodsSvg } from '@/components/PoeticsPodsSvg';
import { useAuth } from '@/hooks/useAuth';


interface AccessRequest {
  id: string;
  email: string;
  full_name: string;
  requested_org_name: string | null;
  message: string | null;
  status: string;
  created_at: string;
}

interface Organization {
  id: string;
  name: string;
  slug: string;
  created_at: string;
}

function getErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  // Handle Supabase PostgrestError and other plain objects with a message property
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = (error as Record<string, unknown>).message;
    if (typeof msg === 'string' && msg) return msg;
  }

  return fallback;
}

export default function PlatformDashboard() {
  const { toast } = useToast();
  const { memberships, selectOrganization, jumpIntoOrg, isPlatformOwner } = useAuth();
  const [tab, setTab] = useState('requests');
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [orgs, setOrgs] = useState<Organization[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewing, setReviewing] = useState<AccessRequest | null>(null);
  const [mode, setMode] = useState<'create_org' | 'add_to_org'>('create_org');
  const [orgName, setOrgName] = useState('');
  const [targetOrgId, setTargetOrgId] = useState<string>('');
  const [role, setRole] = useState('admin');
  const [working, setWorking] = useState(false);

  // Create-org dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [creating, setCreating] = useState(false);

  const slugify = (s: string) =>
    s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '').slice(0, 50) || 'org';

  const handleCreateOrg = async () => {
    const trimmed = newOrgName.trim();
    if (!trimmed) return;
    setCreating(true);
    try {
      const slug = `${slugify(trimmed)}-${Math.random().toString(36).slice(2, 6)}`;
      const { error } = await supabase
        .from('organizations')
        .insert({ name: trimmed.slice(0, 120), slug });
      if (error) throw error;
      toast({ title: 'Organization created', description: trimmed });
      setNewOrgName('');
      setCreateOpen(false);
      fetchAll();
    } catch (error: unknown) {
      toast({ title: 'Create failed', description: getErrorMessage(error, 'Could not create organization'), variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const handleJumpInto = (orgId: string) => {
    // Platform owners can jump into any org (including freshly created ones) —
    // the reload re-fetches all orgs and activates the selected one.
    if (isPlatformOwner) {
      jumpIntoOrg(orgId);
      return;
    }
    const isMember = memberships.some(m => m.organization_id === orgId);
    if (!isMember) {
      toast({
        title: 'Reload required',
        description: 'Refresh the page so the new org appears in your switcher.',
        variant: 'destructive',
      });
      return;
    }
    selectOrganization(orgId);
  };


  const fetchAll = useCallback(async () => {
    setLoading(true);
    const [r, o] = await Promise.all([
      supabase.from('access_requests').select('*').order('created_at', { ascending: false }),
      supabase.from('organizations').select('id, name, slug, created_at').order('created_at', { ascending: false }),
    ]);
    if (r.data) setRequests(r.data as AccessRequest[]);
    if (o.data) setOrgs(o.data as Organization[]);
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const openReview = (req: AccessRequest) => {
    setReviewing(req);
    setMode('create_org');
    setOrgName(req.requested_org_name || '');
    setRole('admin');
    setTargetOrgId(orgs[0]?.id || '');
  };

  const handleApprove = async () => {
    if (!reviewing) return;
    setWorking(true);
    try {
      const { error } = await supabase.functions.invoke('approve-access-request', {
        body: {
          request_id: reviewing.id,
          mode,
          org_name: orgName.trim(),
          organization_id: targetOrgId,
          role,
        },
      });
      if (error) throw error;
      toast({ title: 'Approved', description: 'Invite sent to requester.' });
      setReviewing(null);
      fetchAll();
    } catch (error: unknown) {
      toast({ title: 'Approve failed', description: getErrorMessage(error, 'Could not approve request'), variant: 'destructive' });
    } finally {
      setWorking(false);
    }
  };

  const handleReject = async (req: AccessRequest) => {
    setWorking(true);
    try {
      const { error } = await supabase.functions.invoke('reject-access-request', {
        body: { request_id: req.id },
      });
      if (error) throw error;
      toast({ title: 'Request rejected' });
      fetchAll();
    } catch (error: unknown) {
      toast({ title: 'Reject failed', description: getErrorMessage(error, 'Could not reject request'), variant: 'destructive' });
    } finally {
      setWorking(false);
    }
  };

  const pendingCount = requests.filter(r => r.status === 'pending').length;

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border px-4 md:px-6 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <PoeticsPodsSvg className="h-4" />
          <span className="text-xs text-muted-foreground">Platform</span>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link to="/app"><ArrowLeft className="w-4 h-4 mr-2" />Back to app</Link>
        </Button>
      </header>

      <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-medium text-foreground">Platform owner</h1>
          <p className="text-sm text-muted-foreground mt-1">Manage access requests and organizations across Poetics Pods.</p>
        </div>

        <div className="space-y-4">
          <div className="inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground">
            <button
              type="button"
              onClick={() => setTab('requests')}
              className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all ${tab === 'requests' ? 'bg-background text-foreground shadow-sm' : 'hover:text-foreground'}`}
            >
              <Inbox className="w-3.5 h-3.5" />
              Access requests
              {pendingCount > 0 && <Badge variant="secondary" className="ml-1 h-5">{pendingCount}</Badge>}
            </button>
            <button
              type="button"
              onClick={() => setTab('orgs')}
              className={`inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium transition-all ${tab === 'orgs' ? 'bg-background text-foreground shadow-sm' : 'hover:text-foreground'}`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Organizations
            </button>
          </div>

          {tab === 'requests' && (loading ? (
              <div className="flex items-center justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
            ) : requests.length === 0 ? (
              <div className="text-center py-12 text-sm text-muted-foreground">No access requests yet.</div>
            ) : (
              <div className="border border-border rounded-xl divide-y divide-border overflow-hidden">
                {requests.map(req => (
                  <div key={req.id} className="p-4 bg-card flex flex-col md:flex-row md:items-center gap-3">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium text-foreground">{req.full_name}</span>
                        <Badge variant={req.status === 'pending' ? 'default' : req.status === 'approved' ? 'secondary' : 'outline'} className="text-[10px]">
                          {req.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground">{req.email}</p>
                      {req.requested_org_name && (
                        <p className="text-xs text-muted-foreground mt-1">Requested org: <span className="text-foreground">{req.requested_org_name}</span></p>
                      )}
                      {req.message && (
                        <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{req.message}</p>
                      )}
                    </div>
                    {req.status === 'pending' && (
                      <div className="flex items-center gap-2 shrink-0">
                        <Button size="sm" variant="outline" onClick={() => handleReject(req)} disabled={working}>
                          <X className="w-3.5 h-3.5 mr-1" />Reject
                        </Button>
                        <Button size="sm" onClick={() => openReview(req)}>
                          <Check className="w-3.5 h-3.5 mr-1" />Approve
                        </Button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )
          )}

          {tab === 'orgs' && (
            <div className="space-y-3">
              <div className="flex justify-end">
                <Button size="sm" onClick={() => { setNewOrgName(''); setCreateOpen(true); }}>
                  <Plus className="w-4 h-4 mr-1.5" />New organization
                </Button>
              </div>
              {loading ? (
                <div className="flex items-center justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
              ) : orgs.length === 0 ? (
                <div className="text-center py-12 text-sm text-muted-foreground">No organizations yet.</div>
              ) : (
                <div className="border border-border rounded-xl divide-y divide-border overflow-hidden">
                  {orgs.map(o => (
                    <div key={o.id} className="p-4 bg-card flex items-center gap-3">
                      <Link to={`/platform/org/${o.id}`} className="flex-1 min-w-0 group">
                        <div className="text-sm font-medium text-foreground group-hover:underline truncate">{o.name}</div>
                        <div className="text-xs text-muted-foreground truncate">{o.slug} · created {new Date(o.created_at).toLocaleDateString()}</div>
                      </Link>
                      <Button size="sm" variant="outline" onClick={() => handleJumpInto(o.id)}>
                        <LogIn className="w-3.5 h-3.5 mr-1.5" />Jump in
                      </Button>
                      <Button asChild size="sm" variant="ghost">
                        <Link to={`/platform/org/${o.id}`}>Manage<ArrowRight className="w-3.5 h-3.5 ml-1" /></Link>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

        </div>
      </div>

      <Dialog open={!!reviewing} onOpenChange={(o) => !o && setReviewing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve {reviewing?.full_name}</DialogTitle>
            <DialogDescription>Choose how to grant access for {reviewing?.email}.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="flex gap-2">
              <Button
                variant={mode === 'create_org' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setMode('create_org')}
                className="flex-1"
              >Create new org</Button>
              <Button
                variant={mode === 'add_to_org' ? 'default' : 'outline'}
                size="sm"
                onClick={() => setMode('add_to_org')}
                className="flex-1"
              >Add to existing</Button>
            </div>

            {mode === 'create_org' ? (
              <div className="space-y-2">
                <Label>Organization name</Label>
                <Input value={orgName} onChange={(e) => setOrgName(e.target.value)} maxLength={120} placeholder="e.g. Acme VR" />
                <p className="text-xs text-muted-foreground">{reviewing?.full_name} will be the super admin of this new org.</p>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <Label>Organization</Label>
                  <Select value={targetOrgId} onValueChange={setTargetOrgId}>
                    <SelectTrigger><SelectValue placeholder="Pick an org" /></SelectTrigger>
                    <SelectContent>
                      {orgs.map(o => <SelectItem key={o.id} value={o.id}>{o.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Role</Label>
                  <Select value={role} onValueChange={setRole}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="super_admin">Super Admin</SelectItem>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="station_manager">Station Manager</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setReviewing(null)}>Cancel</Button>
            <Button onClick={handleApprove} disabled={working || (mode === 'create_org' ? !orgName.trim() : !targetOrgId)}>
              {working ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Approve & send invite'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>New organization</DialogTitle>
            <DialogDescription>Creates an empty org. Add members from its detail page.</DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label>Organization name</Label>
            <Input
              value={newOrgName}
              onChange={(e) => setNewOrgName(e.target.value)}
              maxLength={120}
              placeholder="e.g. Acme VR"
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</Button>
            <Button onClick={handleCreateOrg} disabled={creating || !newOrgName.trim()}>
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

