import { useState, useMemo, useCallback, useEffect, lazy, Suspense } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { usePods } from '@/hooks/usePods';
import { useSetupRequests } from '@/hooks/useSetupRequests';
import { useIsMobile } from '@/hooks/use-mobile';
import { useNotificationSound } from '@/hooks/useNotificationSound';
import { useToast } from '@/hooks/use-toast';
import { useTimeslots } from '@/hooks/useTimeslots';
import { useEvents } from '@/hooks/useEvents';
import { useEventPods } from '@/hooks/useEventPods';
import { useExperiences } from '@/hooks/useExperiences';
import { useAutoExperienceAssign } from '@/hooks/useAutoExperienceAssign';
import { useAutoClearExpiredLaunch } from '@/hooks/useAutoClearExpiredLaunch';
import { usePodDevices } from '@/hooks/usePodDevices';
import { usePodActions } from '@/hooks/usePodActions';
import { useSetupRequestActions } from '@/hooks/useSetupRequestActions';
import { Header } from '@/components/Header';
import { DashboardSidebar } from '@/components/DashboardSidebar';
import { PodOverviewSidebar } from '@/components/PodOverviewSidebar';
import { PodDetailSheet } from '@/components/PodDetailSheet';

import { SetupRequestBanner } from '@/components/SetupRequestBanner';
import { SetupRequestDialog } from '@/components/SetupRequestDialog';
import { DashboardSkeleton, MobileDashboardSkeleton } from '@/components/DashboardSkeleton';
import { MobileBottomNav } from '@/components/MobileBottomNav';
import { AnimatedPage } from '@/components/AnimatedLayout';
import { EventsManager } from '@/components/EventsManager';
import { Pod, OperatorMode, SetupRequest } from '@/types/pod';
import { Loader2 } from 'lucide-react';

// Lazy-load heavy view components (recharts, react-day-picker, html5-qrcode, etc.)
const FloorMapView = lazy(() => import('@/components/FloorMapView').then(m => ({ default: m.FloorMapView })));
const TimeslotView = lazy(() => import('@/components/TimeslotView').then(m => ({ default: m.TimeslotView })));
const ExperiencesManagerComponent = lazy(() => import('@/components/ExperiencesManager').then(m => ({ default: m.ExperiencesManager })));
const ReportsPage = lazy(() => import('@/pages/ReportsPage').then(m => ({ default: m.ReportsPage })));
const GuestsManager = lazy(() => import('@/components/GuestsManager').then(m => ({ default: m.GuestsManager })));
const SettingsPage = lazy(() => import('@/components/settings/SettingsPage').then(m => ({ default: m.SettingsPage })));
const DevicesPage = lazy(() => import('@/components/DevicesPage').then(m => ({ default: m.DevicesPage })));
const ControlCenterPage = lazy(() => import('@/components/ControlCenterPage').then(m => ({ default: m.ControlCenterPage })));
const MobileStationLayout = lazy(() => import('@/components/MobileStationLayout').then(m => ({ default: m.MobileStationLayout })));

const ViewFallback = () => (
  <div className="flex items-center justify-center h-64">
    <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
  </div>
);

interface DashboardProps {
  operatorName: string;
  operatorMode: OperatorMode;
  organizationName?: string;
  onLogout: () => void;
  allowedRole?: 'super_admin' | 'admin' | 'station_manager';
  organizationId?: string | null;
  userId?: string | null;
  isPlatformOwner?: boolean;
}

export function Dashboard({ operatorName, operatorMode, organizationName, onLogout, allowedRole, organizationId, userId, isPlatformOwner }: DashboardProps) {
  const { playAlertSound } = useNotificationSound();
  const { toast } = useToast();
  const isMobile = useIsMobile();
  // Role is authority; a stale layout/mode preference must not grant editing.
  const canManageOperations = Boolean(isPlatformOwner || allowedRole === 'admin' || allowedRole === 'super_admin');
  const effectiveOperatorMode = canManageOperations ? operatorMode : 'station';
  const isCentralMode = effectiveOperatorMode === 'central';
  const isStationMode = effectiveOperatorMode === 'station';
  const canViewReports = Boolean(isPlatformOwner || allowedRole === 'super_admin');

  const handlePodError = useCallback((pod: Pod) => {
    playAlertSound();
    toast({
      title: "⚠️ Pod Error Alert",
      description: `${pod.name} has entered Error state`,
      variant: "destructive",
    });
  }, [playAlertSound, toast]);

  const handleNewSetupRequest = useCallback((request: SetupRequest) => {
    if (isStationMode) {
      playAlertSound();
      toast({
        title: "📋 New Setup Request",
        description: `Set up ${request.guest_name} - requested by ${request.requested_by}`,
      });
    }
  }, [isStationMode, playAlertSound, toast]);

  const { pods, loading, isConnected, hasPendingUpdates, updatePod, addPod, deletePod, reorderPod } = usePods({
    onPodError: handlePodError
  });

  const {
    requests: setupRequests,
    completedRequests,
    createRequest,
    acknowledgeRequest,
    completeRequest,
    cancelRequest,
    getRequestsForPod,
  } = useSetupRequests({
    onNewRequest: handleNewSetupRequest,
  });

  const { events } = useEvents();
  const activeEvent = useMemo(() => events.find(e => e.is_active), [events]);
  const { reservations } = useTimeslots(activeEvent?.id);
  const { experiences } = useExperiences();
  const { getFilteredPods } = useEventPods(activeEvent?.id);

  // Only auto-assign for today's events — never modify pod state from past/future events
  const isActiveEventToday = useMemo(() => {
    if (!activeEvent) return false;
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const match = activeEvent.event_date === today;
    if (!match) {
      console.log(`[AutoAssign] Blocked: event date ${activeEvent.event_date} ≠ today ${today}`);
    }
    return match;
  }, [activeEvent]);

  // Live headset telemetry — the source of truth for playback state.
  const { byPodId: deviceByPod } = usePodDevices();

  useAutoExperienceAssign({
    pods,
    reservations,
    experiences,
    operatorName,
    updatePod,
    deviceByPod,
    enabled: isCentralMode && isActiveEventToday,
  });

  // Independent safety cleanup: clear stale "launched" intent once a session's
  // eta has passed — runs regardless of any active event so manually-launched
  // pods don't get stuck as phantom "Unverified" overtime.
  useAutoClearExpiredLaunch({
    pods,
    updatePod,
    deviceByPod,
    enabled: isCentralMode,
  });

  // Extracted action hooks
  const { handleUpdatePosition, handleClearPod, handleLaunchFromTimeslot } = usePodActions({
    pods, experiences, operatorName, updatePod,
  });

  const {
    setupRequestPod,
    setupDialogInitialData,
    handleRequestSetupFromTimeslot,
    handleSubmitSetupRequest,
    handleAcknowledgeRequest,
    handleCompleteRequest,
    handleCancelRequest,
    closeSetupDialog,
  } = useSetupRequestActions({
    pods, experiences, operatorName, setupRequests,
    updatePod, createRequest, acknowledgeRequest, completeRequest, cancelRequest,
  });

  const [selectedPod, setSelectedPod] = useState<Pod | null>(null);
  const [showDetail, setShowDetail] = useState(false);
  
  type LayoutMode = 'floormap' | 'timeslots' | 'control' | 'events' | 'experiences' | 'reports' | 'guests' | 'devices' | 'settings';
  const VALID_MODES: LayoutMode[] = ['floormap', 'timeslots', 'control', 'events', 'experiences', 'reports', 'guests', 'devices', 'settings'];
  const STATION_MODES: LayoutMode[] = ['floormap', 'timeslots', 'guests', 'settings'];
  const LAYOUT_STORAGE_KEY = 'poetics_layout_mode';

  // URL slug <-> internal mode mapping (kebab-case for URLs)
  const PATH_TO_MODE: Record<string, LayoutMode> = {
    '/app/timeslots': 'timeslots',
    '/app/control': 'control',
    '/app/events': 'events',
    '/app/experiences': 'experiences',
    '/app/floor-map': 'floormap',
    '/app/guests': 'guests',
    '/app/devices': 'devices',
    '/app/reports': 'reports',
    '/app/settings': 'settings',
  };
  const MODE_TO_PATH: Record<LayoutMode, string> = {
    timeslots: '/app/timeslots',
    control: '/app/control',
    events: '/app/events',
    experiences: '/app/experiences',
    floormap: '/app/floor-map',
    guests: '/app/guests',
    devices: '/app/devices',
    reports: '/app/reports',
    settings: '/app/settings',
  };

  const location = useLocation();
  const navigate = useNavigate();

  // Derive layoutMode from URL. Fall back to localStorage on `/`.
  const layoutMode: LayoutMode = useMemo(() => {
    const fromPath = PATH_TO_MODE[location.pathname];
    if (fromPath) {
      if (!canManageOperations && !STATION_MODES.includes(fromPath)) return 'timeslots';
      if (fromPath === 'reports' && !canViewReports) return 'timeslots';
      return fromPath;
    }
    if (typeof window !== 'undefined') {
      const saved = localStorage.getItem(LAYOUT_STORAGE_KEY) as LayoutMode | null;
      if (saved && VALID_MODES.includes(saved)) {
        if (!canManageOperations && !STATION_MODES.includes(saved)) return 'timeslots';
        if (saved === 'reports' && !canViewReports) return 'timeslots';
        return saved;
      }
    }
    return 'timeslots';
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, canManageOperations, canViewReports]);

  // If user lands on `/`, replace URL with the resolved view so refresh/share works.
  useEffect(() => {
    if (location.pathname === '/app' || location.pathname === '/app/') {
      navigate(MODE_TO_PATH[layoutMode], { replace: true });
    } else if (PATH_TO_MODE[location.pathname] && PATH_TO_MODE[location.pathname] !== layoutMode) {
      navigate('/app/timeslots', { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname, layoutMode]);

  // Persist last view + navigate
  const setLayoutMode = useCallback((mode: LayoutMode) => {
    if ((!canManageOperations && !STATION_MODES.includes(mode)) || (mode === 'reports' && !canViewReports)) {
      navigate('/app/timeslots');
      return;
    }
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, mode);
    } catch {
      // Ignore storage write failures and continue routing normally.
    }
    navigate(MODE_TO_PATH[mode]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate, canManageOperations, canViewReports]);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState(false);

  const eventFilteredPods = useMemo(() => {
    const filtered = getFilteredPods(pods);
    return [...filtered].sort((a, b) => a.sort_order - b.sort_order);
  }, [pods, getFilteredPods]);

  const handlePodClick = (pod: Pod) => {
    if (isCentralMode) return;
    setSelectedPod(pod);
    setShowDetail(true);
  };

  if (loading) {
    return isMobile ? <MobileDashboardSkeleton /> : <DashboardSkeleton />;
  }

  return (
    <div className="h-screen bg-background flex flex-col overflow-hidden">
      <Header
        isConnected={isConnected}
        hasPendingUpdates={hasPendingUpdates}
        operatorName={operatorName}
        operatorMode={effectiveOperatorMode}
        organizationName={organizationName}
        onLogout={onLogout}
        isMobile={isMobile}
        onNavigateToSettings={() => setLayoutMode('settings')}
        isPlatformOwner={isPlatformOwner}
      />

      <div className="flex flex-1 overflow-hidden">
        {!isMobile && (
          <DashboardSidebar
            layoutMode={layoutMode}
            onLayoutModeChange={setLayoutMode}
            collapsed={sidebarCollapsed}
            onCollapsedChange={setSidebarCollapsed}
            operatorMode={effectiveOperatorMode}
            allowedRole={isPlatformOwner ? 'super_admin' : allowedRole}
          />
        )}

        <main className={`flex-1 overflow-auto p-4 md:p-6 ${isMobile && !isStationMode ? 'pb-20' : ''}`}>
          {isMobile && isStationMode ? (
            <Suspense fallback={<ViewFallback />}>
              <MobileStationLayout
                pods={pods}
                setupRequests={setupRequests}
                completedRequests={completedRequests}
                operatorName={operatorName}
                operatorMode={effectiveOperatorMode}
                onPodClick={handlePodClick}
                onAcknowledgeRequest={handleAcknowledgeRequest}
                onCompleteRequest={handleCompleteRequest}
                onManageEvents={() => setLayoutMode('events')}
              />
            </Suspense>
          ) : (
          <>
            {setupRequests.length > 0 && (
              <SetupRequestBanner
                requests={setupRequests}
                pods={pods}
                operatorName={operatorName}
                onAcknowledge={handleAcknowledgeRequest}
                onComplete={handleCompleteRequest}
                onCancel={isCentralMode ? handleCancelRequest : undefined}
              />
            )}

            <AnimatedPage layoutKey={layoutMode}>
              <Suspense fallback={<ViewFallback />}>
                {layoutMode === 'settings' ? (
                  <SettingsPage
                    isSuperAdmin={canViewReports}
                    organizationId={organizationId}
                    currentUserId={userId}
                  />
                ) : layoutMode === 'guests' ? (
                  <GuestsManager />
                ) : layoutMode === 'devices' ? (
                  <DevicesPage />
                ) : layoutMode === 'reports' && canViewReports ? (
                  <ReportsPage />
                ) : layoutMode === 'events' ? (
                  <EventsManager
                    onViewInTimeslots={() => setLayoutMode('timeslots')}
                  />
                ) : layoutMode === 'experiences' ? (
                  <ExperiencesManagerComponent />
                ) : layoutMode === 'control' ? (
                  <ControlCenterPage
                    operatorName={operatorName}
                    onManageDevices={() => setLayoutMode('devices')}
                  />
                ) : layoutMode === 'timeslots' ? (
                  <TimeslotView
                    pods={pods}
                    operatorMode={effectiveOperatorMode}
                    canEdit={canManageOperations && isCentralMode}
                    onRequestSetup={isCentralMode ? handleRequestSetupFromTimeslot : undefined}
                    onLaunch={isCentralMode ? handleLaunchFromTimeslot : undefined}
                    onManageEvents={isCentralMode ? () => setLayoutMode('events') : undefined}
                  />
                ) : (
                  <FloorMapView
                    pods={eventFilteredPods}
                    onPodClick={handlePodClick}
                    onUpdatePosition={handleUpdatePosition}
                    operatorMode={effectiveOperatorMode}
                    canEdit={canManageOperations && isCentralMode}
                    operatorName={operatorName}
                  />
                )}
              </Suspense>
            </AnimatedPage>
          </>
          )}
        </main>

        {!isMobile && isCentralMode && layoutMode !== 'control' && (
          <PodOverviewSidebar
            pods={eventFilteredPods}
            collapsed={rightSidebarCollapsed}
            onCollapsedChange={setRightSidebarCollapsed}
            operatorName={operatorName}
            onClearPod={handleClearPod}
          />
        )}
      </div>

      {isStationMode && (
        <PodDetailSheet
          pod={selectedPod}
          open={showDetail}
          onOpenChange={setShowDetail}
          onUpdate={updatePod}
          operatorName={operatorName}
          operatorMode={effectiveOperatorMode}
          canEdit={canManageOperations && isCentralMode}
          setupRequests={selectedPod ? getRequestsForPod(selectedPod.id) : []}
        />
      )}

      {isCentralMode && setupRequestPod && (
        <SetupRequestDialog
          pod={setupRequestPod}
          open={!!setupRequestPod}
          onOpenChange={(open) => {
            if (!open) closeSetupDialog();
          }}
          onSubmit={handleSubmitSetupRequest}
          initialGuestName={setupDialogInitialData?.guestName}
          initialExperience={setupDialogInitialData?.experience}
        />
      )}

      {isMobile && !isStationMode && (
        <MobileBottomNav layoutMode={layoutMode} onLayoutModeChange={setLayoutMode} operatorMode={effectiveOperatorMode} allowedRole={isPlatformOwner ? 'super_admin' : allowedRole} />
      )}
    </div>
  );
}
