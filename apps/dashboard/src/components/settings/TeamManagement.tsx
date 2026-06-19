import { useState, useEffect, useCallback } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import { Loader2, Plus, Trash2, UserPlus, Shield, ShieldCheck, Monitor, Clock, Mail, X, Send, AlertTriangle, Link2 } from 'lucide-react';
import type { AppRole } from '@/hooks/useAuth';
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

const SUPER_ADMIN_CONFIRM_WORD = 'DELETE';

interface Member {
  id: string;
  user_id: string;
  role: AppRole;
  display_name: string | null;
  email: string | null;
  created_at: string;
  providers: string[];
  last_sign_in_at: string | null;
}

const PROVIDER_LABEL: Record<string, string> = {
  email: 'Email',
  google: 'Google',
  apple: 'Apple',
};

interface PendingInvite {
  id: string;
  email: string;
  role: AppRole;
  display_name: string | null;
  created_at: string;
  token: string | null;
  expires_at: string | null;
}

type MemberProviderRow = Database['public']['Functions']['get_org_member_providers']['Returns'][number];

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

function genToken(len = 24): string {
  const bytes = new Uint8Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

const INVITE_TTL_DAYS = 14;

interface TeamManagementProps {
  organizationId: string;
  currentUserId: string;
}

const ROLE_META: Record<AppRole, { label: string; icon: typeof Shield; color: string }> = {
  super_admin: { label: 'Super Admin', icon: ShieldCheck, color: 'text-amber-600' },
  admin: { label: 'Admin', icon: Shield, color: 'text-blue-600' },
  station_manager: { label: 'Station Manager', icon: Monitor, color: 'text-muted-foreground' },
};

export function TeamManagement({ organizationId, currentUserId }: TeamManagementProps) {
  const { toast } = useToast();
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<AppRole>('admin');
  const [inviteDisplayName, setInviteDisplayName] = useState('');
  const [inviting, setInviting] = useState(false);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [resendingId, setResendingId] = useState<string | null>(null);
  const [memberToDelete, setMemberToDelete] = useState<Member | null>(null);
  const [confirmWord, setConfirmWord] = useState('');
  const [deleting, setDeleting] = useState(false);

  const fetchMembers = useCallback(async () => {
    const { data, error } = await supabase
      .from('organization_members')
      .select('id, user_id, role, display_name, created_at')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true });

    if (error) {
      console.error('Failed to fetch members:', error);
      return;
    }

    // Fetch profile emails for each member
    const userIds = (data || []).map(m => m.user_id);
    const { data: profiles } = await supabase
      .from('profiles')
      .select('id, email')
      .in('id', userIds);

    const profileMap = new Map((profiles || []).map(p => [p.id, p.email]));

    // Fetch providers via RPC (security-definer fn that reads auth.identities)
    const { data: providerRows } = await supabase.rpc('get_org_member_providers', {
      _org_id: organizationId,
    });
    const providerMap = new Map(
      (providerRows || []).map((row: MemberProviderRow) => [row.user_id, { providers: row.providers || [], last_sign_in_at: row.last_sign_in_at }])
    );

    setMembers(
      (data || []).map(m => {
        const p = providerMap.get(m.user_id);
        return {
          ...m,
          email: profileMap.get(m.user_id) || null,
          providers: p?.providers || [],
          last_sign_in_at: p?.last_sign_in_at || null,
        };
      })
    );
    setLoading(false);
  }, [organizationId]);

  const fetchPendingInvites = useCallback(async () => {
    const { data } = await supabase
      .from('pending_invitations')
      .select('id, email, role, display_name, created_at, token, expires_at')
      .eq('organization_id', organizationId)
      .is('claimed_at', null)
      .order('created_at', { ascending: false });

    setPendingInvites((data || []) as PendingInvite[]);
  }, [organizationId]);

  useEffect(() => {
    fetchMembers();
    fetchPendingInvites();
  }, [fetchMembers, fetchPendingInvites]);

  const handleInvite = async () => {
    if (!inviteEmail.trim()) return;

    setInviting(true);
    try {
      // Look up the user by email in profiles
      const { data: profile, error: profileError } = await supabase
        .from('profiles')
        .select('id')
        .eq('email', inviteEmail.trim().toLowerCase())
        .maybeSingle();

      if (profileError) throw profileError;

      if (profile) {
        // User exists — check if already a member
        const existing = members.find(m => m.user_id === profile.id);
        if (existing) {
          toast({
            title: 'Already a member',
            description: 'This user is already part of the organization.',
            variant: 'destructive',
          });
          setInviting(false);
          return;
        }

        // Add existing user directly (upsert in case member was added in another tab)
        const { error } = await supabase
          .from('organization_members')
          .upsert({
            organization_id: organizationId,
            user_id: profile.id,
            role: inviteRole,
            display_name: inviteDisplayName.trim() || null,
          }, { onConflict: 'organization_id,user_id' });

        if (error) throw error;

        toast({ title: 'Member added', description: `${inviteEmail} added as ${ROLE_META[inviteRole].label}` });
      } else {
        // User doesn't exist yet — store pending invitation with token + send email
        const token = genToken();
        const expiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
        const normalizedEmail = inviteEmail.trim().toLowerCase();

        // Check for existing pending invitation (avoid onConflict mismatch with lower(email) index)
        const { data: existingInvite } = await supabase
          .from('pending_invitations')
          .select('id')
          .eq('email', normalizedEmail)
          .eq('organization_id', organizationId)
          .maybeSingle();

        let pendingError = null;
        if (existingInvite) {
          // Update existing invitation (refresh token + expiry, update role/name)
          const { error } = await supabase
            .from('pending_invitations')
            .update({
              role: inviteRole,
              display_name: inviteDisplayName.trim() || null,
              invited_by: currentUserId,
              token,
              expires_at: expiresAt,
            })
            .eq('id', existingInvite.id);
          pendingError = error;
        } else {
          // Insert new invitation
          const { error } = await supabase
            .from('pending_invitations')
            .insert({
              email: normalizedEmail,
              organization_id: organizationId,
              role: inviteRole,
              display_name: inviteDisplayName.trim() || null,
              invited_by: currentUserId,
              token,
              expires_at: expiresAt,
              created_via: 'org',
            });
          pendingError = error;
        }

        if (pendingError) throw pendingError;

        // Get current user's display name and org name for the email
        const { data: currentProfile } = await supabase
          .from('profiles')
          .select('display_name')
          .eq('id', currentUserId)
          .maybeSingle();

        const { data: org } = await supabase
          .from('organizations')
          .select('name')
          .eq('id', organizationId)
          .maybeSingle();

        const signupUrl = `${window.location.origin}/invite/${token}`;

        const { error: emailError } = await supabase.functions.invoke('send-transactional-email', {
          body: {
            templateName: 'team-invite',
            recipientEmail: inviteEmail.trim().toLowerCase(),
            idempotencyKey: `team-invite-${organizationId}-${inviteEmail.trim().toLowerCase()}-${Date.now()}`,
            templateData: {
              role: ROLE_META[inviteRole].label,
              inviterName: currentProfile?.display_name || 'A team admin',
              organizationName: org?.name || 'Poetics',
              signupUrl,
            },
          },
        });

        if (emailError) {
          console.error('Failed to send invite email:', emailError);
          toast({
            title: 'Invitation saved',
            description: 'Could not send the invite email, but the invitation link is stored.',
          });
        } else {
          toast({
            title: 'Invitation sent',
            description: `An invite email has been sent to ${inviteEmail}.`,
          });
        }
      }

      setInviteEmail('');
      setInviteDisplayName('');
      setInviteRole('admin');
      fetchMembers();
      fetchPendingInvites();
    } catch (error: unknown) {
      toast({ title: 'Failed to add member', description: getErrorMessage(error, 'Could not add member'), variant: 'destructive' });
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (memberId: string, newRole: AppRole) => {
    const member = members.find(m => m.id === memberId);
    if (!member) return;

    // Prevent changing own role
    if (member.user_id === currentUserId) {
      toast({ title: "Can't change your own role", variant: 'destructive' });
      return;
    }

    const { error } = await supabase
      .from('organization_members')
      .update({ role: newRole })
      .eq('id', memberId);

    if (error) {
      toast({ title: 'Failed to update role', description: error.message, variant: 'destructive' });
      return;
    }

    toast({ title: 'Role updated', description: `Changed to ${ROLE_META[newRole].label}` });
    fetchMembers();
  };

  const requestRemove = (memberId: string) => {
    const member = members.find(m => m.id === memberId);
    if (!member) return;
    if (member.user_id === currentUserId) {
      toast({ title: "Can't remove yourself", variant: 'destructive' });
      return;
    }
    setConfirmWord('');
    setMemberToDelete(member);
  };

  const confirmRemove = async () => {
    if (!memberToDelete) return;
    if (memberToDelete.role === 'super_admin' && confirmWord.trim() !== SUPER_ADMIN_CONFIRM_WORD) {
      toast({ title: `Type ${SUPER_ADMIN_CONFIRM_WORD} to confirm`, variant: 'destructive' });
      return;
    }

    setDeleting(true);
    const { error } = await supabase
      .from('organization_members')
      .delete()
      .eq('id', memberToDelete.id);
    setDeleting(false);

    if (error) {
      toast({ title: 'Failed to remove member', description: error.message, variant: 'destructive' });
      return;
    }

    toast({ title: 'Member removed' });
    setMemberToDelete(null);
    setConfirmWord('');
    fetchMembers();
  };
  const handleResendInvite = async (inv: PendingInvite) => {
    setResendingId(inv.id);
    try {
      // Rotate token + extend expiry to ensure freshness on every resend
      const newToken = inv.token || genToken();
      const newExpiresAt = new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();

      const { error: updErr } = await supabase
        .from('pending_invitations')
        .update({ token: newToken, expires_at: newExpiresAt })
        .eq('id', inv.id);
      if (updErr) throw updErr;

      const { data: currentProfile } = await supabase
        .from('profiles')
        .select('display_name')
        .eq('id', currentUserId)
        .maybeSingle();

      const { data: org } = await supabase
        .from('organizations')
        .select('name')
        .eq('id', organizationId)
        .maybeSingle();

      const { error: emailError } = await supabase.functions.invoke('send-transactional-email', {
        body: {
          templateName: 'team-invite',
          recipientEmail: inv.email,
          idempotencyKey: `team-invite-${organizationId}-${inv.email}-${Date.now()}`,
          templateData: {
            role: ROLE_META[inv.role].label,
            inviterName: currentProfile?.display_name || 'A team admin',
            organizationName: org?.name || 'Poetics',
            signupUrl: `${window.location.origin}/invite/${newToken}`,
          },
        },
      });

      if (emailError) throw emailError;

      toast({ title: 'Invitation resent', description: `New invite link sent to ${inv.email}` });
      fetchPendingInvites();
    } catch (error: unknown) {
      toast({ title: 'Failed to resend', description: getErrorMessage(error, 'Could not resend invite'), variant: 'destructive' });
    } finally {
      setResendingId(null);
    }
  };

  const handleCopyInviteLink = async (inv: PendingInvite) => {
    if (!inv.token) {
      toast({ title: 'No link available', description: 'Resend the invite to generate a link.', variant: 'destructive' });
      return;
    }
    const url = `${window.location.origin}/invite/${inv.token}`;
    try {
      await navigator.clipboard.writeText(url);
      toast({ title: 'Link copied', description: url });
    } catch {
      toast({ title: 'Could not copy', description: url, variant: 'destructive' });
    }
  };

  const handleRevokeInvite = async (inviteId: string) => {
    const { error } = await supabase
      .from('pending_invitations')
      .delete()
      .eq('id', inviteId);

    if (error) {
      toast({ title: 'Failed to revoke invitation', description: error.message, variant: 'destructive' });
      return;
    }

    toast({ title: 'Invitation revoked' });
    fetchPendingInvites();
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-48">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-2xl">
      <div>
        <h2 className="text-lg font-semibold text-foreground">Team Members</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Manage who has access to your organization and what they can do.
        </p>
      </div>

      {/* Add member form */}
      <div className="bg-muted/50 border border-border rounded-xl p-4 space-y-4">
        <div className="flex items-center gap-2 text-sm font-medium text-foreground">
          <UserPlus className="w-4 h-4" />
          Add a team member
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="invite-email" className="text-xs">Email</Label>
            <Input
              id="invite-email"
              type="email"
              placeholder="user@example.com"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="invite-name" className="text-xs">Display Name (optional)</Label>
            <Input
              id="invite-name"
              placeholder="John"
              value={inviteDisplayName}
              onChange={e => setInviteDisplayName(e.target.value)}
            />
          </div>
        </div>
        <div className="flex items-end gap-3">
          <div className="space-y-1.5 flex-1">
            <Label className="text-xs">Role</Label>
            <Select value={inviteRole} onValueChange={v => setInviteRole(v as AppRole)}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="super_admin">Super Admin</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
                <SelectItem value="station_manager">Station Manager</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleInvite} disabled={inviting || !inviteEmail.trim()} className="shrink-0">
            {inviting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Plus className="w-4 h-4 mr-2" />}
            Add
          </Button>
        </div>
      </div>

      {/* Members list */}
      <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
        {members.map(member => {
          const meta = ROLE_META[member.role];
          const Icon = meta.icon;
          const isSelf = member.user_id === currentUserId;

          return (
            <div key={member.id} className="flex items-center gap-3 px-4 py-3 bg-card">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-medium text-foreground truncate">
                    {member.display_name || member.email || 'Unknown'}
                  </span>
                  {isSelf && (
                    <Badge variant="secondary" className="text-[10px] px-1.5 py-0">You</Badge>
                  )}
                  {member.providers.length === 0 ? (
                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 text-muted-foreground">
                      Never signed in
                    </Badge>
                  ) : (
                    member.providers.map(p => (
                      <Badge key={p} variant="outline" className="text-[10px] px-1.5 py-0">
                        {PROVIDER_LABEL[p] || p}
                      </Badge>
                    ))
                  )}
                </div>
                {member.email && member.display_name && (
                  <p className="text-xs text-muted-foreground truncate">{member.email}</p>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {isSelf ? (
                  <Badge variant="outline" className="gap-1">
                    <Icon className={`w-3 h-3 ${meta.color}`} />
                    {meta.label}
                  </Badge>
                ) : (
                  <Select value={member.role} onValueChange={v => handleRoleChange(member.id, v as AppRole)}>
                    <SelectTrigger className="w-[160px] h-8 text-xs">
                      <div className="flex items-center gap-1.5">
                        <Icon className={`w-3 h-3 ${meta.color}`} />
                        <SelectValue />
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="super_admin">Super Admin</SelectItem>
                      <SelectItem value="admin">Admin</SelectItem>
                      <SelectItem value="station_manager">Station Manager</SelectItem>
                    </SelectContent>
                  </Select>
                )}

                {!isSelf && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-destructive hover:text-destructive"
                    onClick={() => requestRemove(member.id)}
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Pending invitations */}
      {pendingInvites.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-muted-foreground" />
            <h3 className="text-sm font-medium text-foreground">Pending Invitations</h3>
            <Badge variant="secondary" className="text-[10px] px-1.5 py-0">{pendingInvites.length}</Badge>
          </div>
          <div className="divide-y divide-border border border-dashed border-border rounded-xl overflow-hidden">
            {pendingInvites.map(inv => {
              const meta = ROLE_META[inv.role];
              const Icon = meta.icon;
              return (
                <div key={inv.id} className="flex items-center gap-3 px-4 py-3 bg-card/50">
                  <Mail className="w-4 h-4 text-muted-foreground flex-shrink-0" />
                  <div className="flex-1 min-w-0">
                    <span className="text-sm text-foreground truncate block">
                      {inv.email}
                    </span>
                    <span className="text-xs text-muted-foreground">
                      {inv.display_name && <>{inv.display_name} · </>}
                      {inv.expires_at
                        ? `Expires ${new Date(inv.expires_at).toLocaleDateString()}`
                        : 'No expiry'}
                    </span>
                  </div>
                  <Badge variant="outline" className="gap-1 shrink-0">
                    <Icon className={`w-3 h-3 ${meta.color}`} />
                    {meta.label}
                  </Badge>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
                    onClick={() => handleCopyInviteLink(inv)}
                    title="Copy invite link"
                    disabled={!inv.token}
                  >
                    <Link2 className="w-4 h-4" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-foreground shrink-0"
                    onClick={() => handleResendInvite(inv)}
                    disabled={resendingId === inv.id}
                    title="Resend invitation email (rotates link)"
                  >
                    {resendingId === inv.id ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8 text-muted-foreground hover:text-destructive shrink-0"
                    onClick={() => handleRevokeInvite(inv.id)}
                    title="Revoke invitation"
                  >
                    <X className="w-4 h-4" />
                  </Button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Role explanations */}
      <div className="text-xs text-muted-foreground space-y-1 pt-2">
        <p><strong>Super Admin</strong> — Full access including team & org management</p>
        <p><strong>Admin</strong> — Manage events, pods, experiences, and reports</p>
        <p><strong>Station Manager</strong> — View timeslots, floor map, and check in guests</p>
      </div>

      <AlertDialog open={!!memberToDelete} onOpenChange={(open) => { if (!open) { setMemberToDelete(null); setConfirmWord(''); } }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              {memberToDelete?.role === 'super_admin' && <AlertTriangle className="w-5 h-5 text-destructive" />}
              Remove {memberToDelete?.display_name || memberToDelete?.email || 'member'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {memberToDelete?.role === 'super_admin' ? (
                <>
                  You're about to remove a <strong>Super Admin</strong>. This is a destructive action and cannot be undone.
                  Type <strong>{SUPER_ADMIN_CONFIRM_WORD}</strong> below to confirm.
                </>
              ) : (
                <>This will revoke their access to the organization. They can be re-invited later.</>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {memberToDelete?.role === 'super_admin' && (
            <Input
              autoFocus
              value={confirmWord}
              onChange={(e) => setConfirmWord(e.target.value)}
              placeholder={`Type ${SUPER_ADMIN_CONFIRM_WORD} to confirm`}
            />
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => { e.preventDefault(); confirmRemove(); }}
              disabled={deleting || (memberToDelete?.role === 'super_admin' && confirmWord.trim() !== SUPER_ADMIN_CONFIRM_WORD)}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deleting ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : null}
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
