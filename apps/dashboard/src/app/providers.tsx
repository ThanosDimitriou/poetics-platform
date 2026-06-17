import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type PropsWithChildren } from 'react';
import { supabase } from '@/lib/supabase';
import { OrganizationContext, type AppRole, type OrganizationContextValue, type OrganizationMembership } from './organization-context';

const queryClient = new QueryClient();
const ORGANIZATION_STORAGE_KEY = 'poetics.organizationId';

function getInitialOrganizationId() {
  return localStorage.getItem(ORGANIZATION_STORAGE_KEY) ?? import.meta.env.VITE_DEFAULT_ORGANIZATION_ID ?? '';
}

interface OrganizationMemberRow {
  organization_id: string;
  role: AppRole;
  display_name: string | null;
  organizations:
    | {
        name: string | null;
      }
    | Array<{
        name: string | null;
      }>
    | null;
}

export function Providers({ children }: PropsWithChildren) {
  const [organizationId, setOrganizationIdState] = useState(getInitialOrganizationId);
  const [memberships, setMemberships] = useState<OrganizationMembership[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [displayName, setDisplayName] = useState<string | null>(null);

  const applyOrganizationSelection = useCallback((nextValue: string) => {
    localStorage.setItem(ORGANIZATION_STORAGE_KEY, nextValue);
    setOrganizationIdState(nextValue);
  }, []);

  const loadMemberships = useCallback(
    async (userId: string) => {
      const { data, error } = await supabase
        .from('organization_members')
        .select('organization_id, role, display_name, organizations(name)')
        .eq('user_id', userId);

      if (error) {
        console.warn('Unable to load organization memberships.', error);
        setMemberships([]);
        setIsLoading(false);
        return;
      }

      const typedRows = (data ?? []) as OrganizationMemberRow[];
      const nextMemberships = typedRows.map<OrganizationMembership>((row) => ({
        organizationId: row.organization_id,
        organizationName: Array.isArray(row.organizations)
          ? (row.organizations[0]?.name ?? 'Unknown organization')
          : (row.organizations?.name ?? 'Unknown organization'),
        role: row.role,
        displayName: row.display_name
      }));

      setMemberships(nextMemberships);

      if (nextMemberships.length === 0) {
        setIsLoading(false);
        return;
      }

      const savedOrganizationId = localStorage.getItem(ORGANIZATION_STORAGE_KEY);
      const matchedOrganization = nextMemberships.find((membership) => membership.organizationId === savedOrganizationId);
      applyOrganizationSelection(matchedOrganization?.organizationId ?? nextMemberships[0].organizationId);
      setIsLoading(false);
    },
    [applyOrganizationSelection]
  );

  useEffect(() => {
    let isActive = true;

    const handleSession = async () => {
      const { data } = await supabase.auth.getSession();
      if (!isActive) {
        return;
      }

      const session = data.session;
      setIsAuthenticated(Boolean(session?.user));
      setUserEmail(session?.user.email ?? null);
      setDisplayName((session?.user.user_metadata?.display_name as string | undefined) ?? null);

      if (!session?.user) {
        setMemberships([]);
        setIsLoading(false);
        return;
      }

      await loadMemberships(session.user.id);
    };

    void handleSession();

    const {
      data: { subscription }
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!isActive) {
        return;
      }

      setIsLoading(true);
      setIsAuthenticated(Boolean(session?.user));
      setUserEmail(session?.user.email ?? null);
      setDisplayName((session?.user.user_metadata?.display_name as string | undefined) ?? null);

      if (!session?.user) {
        setMemberships([]);
        setIsLoading(false);
        return;
      }

      void loadMemberships(session.user.id);
    });

    return () => {
      isActive = false;
      subscription.unsubscribe();
    };
  }, [loadMemberships]);

  const signIn = useCallback(async (email: string, password: string) => {
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      throw error;
    }
  }, []);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) {
      throw error;
    }

    setMemberships([]);
    setIsAuthenticated(false);
    setUserEmail(null);
    setDisplayName(null);
  }, []);

  const selectOrganization = useCallback(
    (nextValue: string) => {
      const membership = memberships.find((entry) => entry.organizationId === nextValue);
      if (!membership) {
        return;
      }
      applyOrganizationSelection(membership.organizationId);
    },
    [applyOrganizationSelection, memberships]
  );

  const value = useMemo<OrganizationContextValue>(
    () => {
      const selectedMembership = memberships.find((membership) => membership.organizationId === organizationId) ?? null;
      const allowedRole = selectedMembership?.role ?? null;
      const operatorMode = allowedRole ? (allowedRole === 'station_manager' ? 'station' : 'central') : null;
      const canManagePods = allowedRole === 'super_admin' || allowedRole === 'admin';
      const canManageDevices = allowedRole === 'super_admin' || allowedRole === 'admin';
      const canManageCommands = allowedRole === 'super_admin' || allowedRole === 'admin';

      return {
      isLoading,
      isAuthenticated,
      userEmail,
      displayName,
      selectedOrganizationName: selectedMembership?.organizationName ?? null,
      selectedMembership,
      memberships,
      organizationId,
      allowedRole,
      operatorMode,
      canManagePods,
      canManageDevices,
      canManageCommands,
      setManualOrganizationId: applyOrganizationSelection,
      selectOrganization,
      setOrganizationId: (nextValue) => {
        applyOrganizationSelection(nextValue);
      },
      signIn,
      signOut
      };
    },
    [applyOrganizationSelection, displayName, isAuthenticated, isLoading, memberships, organizationId, selectOrganization, signIn, signOut, userEmail]
  );

  return (
    <QueryClientProvider client={queryClient}>
      <OrganizationContext.Provider value={value}>{children}</OrganizationContext.Provider>
    </QueryClientProvider>
  );
}