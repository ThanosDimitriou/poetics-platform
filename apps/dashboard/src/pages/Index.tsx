import { } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { LoginPage } from './LoginPage';
import { OrgSelectPage } from './OrgSelectPage';
import { Loader2 } from 'lucide-react';
import { OrganizationProvider } from '@/hooks/useOrganization';
import { PodDevicesProvider } from '@/hooks/usePodDevices';
import { DashboardSkeleton, MobileDashboardSkeleton } from '@/components/DashboardSkeleton';
import { useIsMobile } from '@/hooks/use-mobile';
import { Dashboard } from './Dashboard';
import { NoAccessPage } from './NoAccessPage';
import { OfflineProvider } from '@/hooks/useOfflineScope';
import { CommandOutcomesProvider } from '@/hooks/useCommandOutcomes';

// Pre-auth/initial validation: minimal centered spinner (no layout to mimic yet)
const AuthSpinner = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <Loader2 className="w-8 h-8 animate-spin text-primary" />
  </div>
);

// Post-auth: branded skeleton mirroring the dashboard layout
const DashboardLoading = () => {
  const isMobile = useIsMobile();
  return isMobile ? <MobileDashboardSkeleton /> : <DashboardSkeleton />;
};

const Index = () => {
  const {
    user,
    isAuthenticated,
    isValidating,
    membershipsLoaded,
    operatorName,
    operatorMode,
    allowedRole,
    organizationId,
    membership,
    memberships,
    needsOrgSelection,
    isPlatformOwner,
    login,
    signup,
    selectOrganization,
    logout,
  } = useAuth();

  if (isValidating) {
    return <AuthSpinner />;
  }

  // After auth is validated, wait until memberships have been fetched at least once
  // before rendering org-dependent UI (prevents flashing the "No Organization" state).
  if (isAuthenticated && !membershipsLoaded) {
    return <DashboardLoading />;
  }

  if (!isAuthenticated) {
    return (
      <LoginPage
        onLogin={async (email, password) => { await login(email, password); }}
        onSignup={async (email, password, name) => { await signup(email, password, name); }}
      />
    );
  }

  if (needsOrgSelection) {
    return (
      <OrgSelectPage
        memberships={memberships}
        onSelect={selectOrganization}
        operatorName={operatorName}
      />
    );
  }

  // If user has no org membership at all, show a message
  if (!membership) {
    return <NoAccessPage email={user?.email || ''} onLogout={logout} />;
  }

  // Wait for mode to be derived (should be instant since membership is set)
  if (!operatorMode) {
    return <DashboardLoading />;
  }

  return (
    <OrganizationProvider value={organizationId}>
      <OfflineProvider organizationId={organizationId!} userId={user!.id}>
      <PodDevicesProvider>
        <CommandOutcomesProvider>
        <Dashboard
          operatorName={operatorName}
          operatorMode={operatorMode}
          organizationName={membership.organization_name}
          onLogout={logout}
          allowedRole={allowedRole}
          organizationId={organizationId}
          userId={user?.id || null}
          isPlatformOwner={isPlatformOwner}
        />
        </CommandOutcomesProvider>
      </PodDevicesProvider>
      </OfflineProvider>
    </OrganizationProvider>
  );
};

export default Index;
