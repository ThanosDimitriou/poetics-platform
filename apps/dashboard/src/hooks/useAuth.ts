import { useState, useEffect, useCallback, useRef } from 'react';
import { supabase } from '@/integrations/supabase/client';
import type { Database } from '@/integrations/supabase/types';
import { OperatorMode } from '@/types/pod';
import type { User, Session } from '@supabase/supabase-js';
import { clearOfflineUserCache } from '@/lib/offlineQueue';
import { useQueryClient } from '@tanstack/react-query';

export type AppRole = 'super_admin' | 'admin' | 'station_manager';

interface OrgMembership {
  organization_id: string;
  organization_name: string;
  role: AppRole;
  display_name: string | null;
}

type OrganizationNameRow = Pick<Database['public']['Tables']['organizations']['Row'], 'name'>;
type PlatformOrganizationRow = Pick<Database['public']['Tables']['organizations']['Row'], 'id' | 'name'>;
type OrganizationMemberRow = Pick<
  Database['public']['Tables']['organization_members']['Row'],
  'organization_id' | 'role' | 'display_name'
> & {
  organizations: OrganizationNameRow | OrganizationNameRow[] | null;
};

interface ClaimInvitationResult {
  claimed?: number;
  healed?: number;
}

function getOrganizationName(organizations: OrganizationMemberRow['organizations']): string {
  if (Array.isArray(organizations)) {
    return organizations[0]?.name ?? 'Unknown';
  }

  return organizations?.name ?? 'Unknown';
}

export function useAuth() {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [isValidating, setIsValidating] = useState(true);
  const [membershipsLoaded, setMembershipsLoaded] = useState(false);
  const [membership, setMembership] = useState<OrgMembership | null>(null);
  const [memberships, setMemberships] = useState<OrgMembership[]>([]);
  const [needsOrgSelection, setNeedsOrgSelection] = useState(false);
  const [isPlatformOwner, setIsPlatformOwner] = useState(false);
  const membershipRequestRef = useRef(0);
  // Tracks the user id we last loaded memberships for. Used to ignore
  // TOKEN_REFRESHED / repeated SIGNED_IN events for the SAME user, which would
  // otherwise reset membershipsLoaded and remount the entire dashboard
  // (skeleton flash + realtime/hook teardown) — i.e. the "constant reload" feel.
  const lastUserIdRef = useRef<string | null>(null);
  const invalidateMembershipRequests = useCallback(() => { membershipRequestRef.current++; }, []);


  // Derive mode from role
  const operatorMode: OperatorMode | null = membership
    ? (membership.role === 'station_manager' ? 'station' : 'central')
    : null;

  const operatorName = membership?.display_name || user?.user_metadata?.display_name || user?.email?.split('@')[0] || '';
  const allowedRole = membership?.role || 'station_manager';
  const organizationId = membership?.organization_id || null;

  const fetchMemberships = useCallback(async (userId: string, isRetry = false) => {
    const requestId = ++membershipRequestRef.current;
    const isStale = () => requestId !== membershipRequestRef.current;

    // Platform owners get virtual super_admin access to every organization.
    const { data: poRow } = await supabase
      .from('platform_admins')
      .select('user_id')
      .eq('user_id', userId)
      .eq('role', 'platform_owner')
      .maybeSingle();
    if (isStale()) return;
    const isPO = !!poRow;
    setIsPlatformOwner(isPO);

    const { data, error } = await supabase
      .from('organization_members')
      .select('organization_id, role, display_name, organizations(name)')
      .eq('user_id', userId);
    if (isStale()) return;

    // For platform owners: merge real memberships with every other organization
    // as a virtual super_admin membership so they can switch into any org.
    if (isPO) {
      const { data: allOrgs } = await supabase
        .from('organizations')
        .select('id, name')
        .order('name');
      if (isStale()) return;

      const realByOrg = new Map<string, OrganizationMemberRow>();
      (data ?? []).forEach((membership) => realByOrg.set(membership.organization_id, membership));

      const ownProfile = await supabase.from('profiles').select('display_name').eq('id', userId).maybeSingle();
      if (isStale()) return;
      const poDisplayName = ownProfile.data?.display_name || null;

      const mapped: OrgMembership[] = (allOrgs ?? []).map((organization: PlatformOrganizationRow) => {
        const real = realByOrg.get(organization.id);
        return {
          organization_id: organization.id,
          organization_name: organization.name,
          role: (real?.role as AppRole) || 'super_admin',
          display_name: real?.display_name || poDisplayName,
        };
      });

      setMemberships(mapped);

      const savedOrgId = localStorage.getItem('poetics_active_org');
      const saved = mapped.find(m => m.organization_id === savedOrgId);
      if (saved) {
        setMembership(saved);
        setNeedsOrgSelection(false);
      } else if (mapped.length === 1) {
        setMembership(mapped[0]);
        setNeedsOrgSelection(false);
      } else {
        setNeedsOrgSelection(true);
      }
      setMembershipsLoaded(true);
      return;
    }

    if (error || !data || data.length === 0) {
      // No memberships found. Try the server-side fallback that claims any
      // unclaimed pending_invitations for this user's email — this protects
      // against trigger timing issues (invite created before/after signup,
      // OAuth flows, case mismatches, etc.).
      let claimErrored = false;
      if (!isRetry) {
        try {
          const { data: claimResult, error: claimErr } = await supabase.functions.invoke(
            'claim-invitation',
            { body: {} }
          );
          if (claimErr) {
            console.warn('[useAuth] claim-invitation failed', claimErr);
            claimErrored = true;
          } else if (((claimResult as ClaimInvitationResult | null)?.claimed ?? 0) > 0 || ((claimResult as ClaimInvitationResult | null)?.healed ?? 0) > 0) {
            // Re-fetch memberships once after claiming or self-healing.
            return fetchMemberships(userId, true);
          }
        } catch (e) {
          console.warn('[useAuth] claim-invitation threw', e);
          claimErrored = true;
        }
      }

      // Still nothing. If this is an OAuth user without a pending invite, reject them.
      // Only proceed with the rejection check when claim-invitation either succeeded
      // (we know definitively there are no matching invites) or was skipped (retry).
      // If claim-invitation errored, we can't be sure — fail open and let the user
      // through to the NoAccessPage so they can request access or refresh.
      const { data: userData } = await supabase.auth.getUser();
      if (isStale()) return;
      const authUser = userData?.user;
      const isOAuthUser = !!authUser?.app_metadata?.provider && authUser.app_metadata.provider !== 'email';
      const userEmail = authUser?.email?.toLowerCase().trim();

      if (isOAuthUser && userEmail && !claimErrored) {
        // Check for any invitation (claimed or unclaimed) — a claimed invitation
        // with no membership means a partial failure in a previous accept flow.
        // Don't reject these users; let them see the NoAccessPage with a helpful
        // message instead of being signed out.
        const { data: invite } = await supabase
          .from('pending_invitations')
          .select('id, claimed_at')
          .ilike('email', userEmail)
          .maybeSingle();
        if (isStale()) return;

        if (!invite) {
          // No invite of any kind — sign them out and surface an error.
          await supabase.auth.signOut();
          setMemberships([]);
          setMembership(null);
          setMembershipsLoaded(true);
          if (typeof window !== 'undefined') {
            sessionStorage.setItem(
              'poetics_auth_error',
              'This Google account is not invited. Please contact your administrator.'
            );
            // Force re-render of login page with error
            window.dispatchEvent(new Event('poetics-auth-error'));
          }
          return;
        }
        // Invitation exists (claimed or unclaimed). If it's unclaimed, the user
        // should open their invite link. If it's claimed but membership is
        // missing, a refresh will re-run claim-invitation to heal it.
      }

      setMemberships([]);
      setMembership(null);
      setMembershipsLoaded(true);
      return;
    }

    const mapped: OrgMembership[] = data.map((membership) => ({
      organization_id: membership.organization_id,
      organization_name: getOrganizationName(membership.organizations),
      role: membership.role as AppRole,
      display_name: membership.display_name,
    }));

    setMemberships(mapped);

    if (mapped.length === 1) {
      setMembership(mapped[0]);
      setNeedsOrgSelection(false);
    } else {
      // Check localStorage for previously selected org
      const savedOrgId = localStorage.getItem('poetics_active_org');
      const saved = mapped.find(m => m.organization_id === savedOrgId);
      if (saved) {
        setMembership(saved);
        setNeedsOrgSelection(false);
      } else {
        setNeedsOrgSelection(true);
      }
    }
    setMembershipsLoaded(true);
  }, []);

  // Listen for auth state changes — set up BEFORE getSession
  useEffect(() => {
    let active = true;
    let authEventVersion = 0;
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      async (event, session) => {
        if (!active || event === 'INITIAL_SESSION') return;
        authEventVersion++;
        setSession(session);
        setUser(session?.user ?? null);

        const nextUserId = session?.user?.id ?? null;

        if (nextUserId) {
          // Only (re)load memberships when the actual user changes. Plain
          // TOKEN_REFRESHED / SIGNED_IN-on-focus events keep the same user id,
          // so we skip the refetch to avoid flashing the dashboard skeleton and
          // tearing down every org-scoped hook and realtime channel.
          if (nextUserId !== lastUserIdRef.current) {
            if (lastUserIdRef.current) clearOfflineUserCache(lastUserIdRef.current);
            queryClient.clear();
            lastUserIdRef.current = nextUserId;
            setMembershipsLoaded(false);
            // Use setTimeout to avoid potential deadlock with Supabase auth
            setTimeout(() => {
              if (active && lastUserIdRef.current === nextUserId) void fetchMemberships(nextUserId);
            }, 0);
          }
        } else {
          membershipRequestRef.current++;
          if (lastUserIdRef.current) clearOfflineUserCache(lastUserIdRef.current);
          queryClient.clear();
          lastUserIdRef.current = null;
          setMembership(null);
          setMemberships([]);
          setNeedsOrgSelection(false);
          setMembershipsLoaded(true);
          setIsPlatformOwner(false);
        }
        setIsValidating(false);
      }
    );

    // Then check existing session
    const initialVersion = authEventVersion;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (!active || authEventVersion !== initialVersion) return;
      setSession(session);
      setUser(session?.user ?? null);
      if (session?.user) {
        if (session.user.id !== lastUserIdRef.current) {
          lastUserIdRef.current = session.user.id;
          setMembershipsLoaded(false);
          fetchMemberships(session.user.id);
        }
      } else {
        lastUserIdRef.current = null;
        setMembershipsLoaded(true);
      }
      setIsValidating(false);
    });

    return () => { active = false; invalidateMembershipRequests(); subscription.unsubscribe(); };
  }, [fetchMemberships, queryClient, invalidateMembershipRequests]);

  const login = useCallback(async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return data;
  }, []);

  const signup = useCallback(async (email: string, password: string, displayName: string) => {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName },
        emailRedirectTo: window.location.origin,
      },
    });
    if (error) throw error;
    return data;
  }, []);

  const selectOrganization = useCallback((orgId: string) => {
    const found = memberships.find(m => m.organization_id === orgId);
    if (found) {
      localStorage.setItem('poetics_active_org', orgId);
      // Hard reload so all React Query caches, realtime channels, and
      // org-scoped hooks are torn down and re-initialised against the new org.
      window.location.reload();
    }
  }, [memberships]);

  // Platform owners have virtual super_admin access to every organization, so
  // they can jump into any org even if it was just created and is not yet in
  // the cached membership list. The reload re-runs fetchMemberships, which
  // re-fetches all orgs and selects the saved one.
  const jumpIntoOrg = useCallback((orgId: string) => {
    if (!orgId) return;
    localStorage.setItem('poetics_active_org', orgId);
    window.location.href = '/app';
  }, []);


  const logout = useCallback(async () => {
    membershipRequestRef.current++;
    if (lastUserIdRef.current) clearOfflineUserCache(lastUserIdRef.current);
    queryClient.clear();
    localStorage.removeItem('poetics_active_org');
    setMembership(null);
    setMemberships([]);
    setNeedsOrgSelection(false);
    await supabase.auth.signOut();
  }, [queryClient]);

  const isAuthenticated = !!session && !!user;
  const needsModeSelection = isAuthenticated && !membership && !needsOrgSelection;

  return {
    user,
    session,
    isAuthenticated,
    isValidating,
    membershipsLoaded,
    operatorName,
    operatorMode,
    allowedRole,
    organizationId,
    membership,
    memberships,
    needsModeSelection,
    needsOrgSelection,
    isPlatformOwner,
    login,
    signup,
    selectOrganization,
    jumpIntoOrg,
    logout,
  };
}
