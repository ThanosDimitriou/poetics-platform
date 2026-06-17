import { useState, useMemo, useCallback } from 'react';
import { Pod, SetupRequest, OperatorMode } from '@/types/pod';
import { MobilePodCardCompact } from './MobilePodCardCompact';
import { TimeslotView } from './TimeslotView';
import { ActiveViewerCard } from './ActiveViewerCard';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Bell, CalendarClock, List, Check, Hand, CheckCircle2, Eye, KeyRound } from 'lucide-react';
import { QrScannerDialog } from './QrScannerDialog';
import { formatDistanceToNow } from 'date-fns';
import { cn } from '@/lib/utils';
import { useEvents } from '@/hooks/useEvents';
import { useTimeslots } from '@/hooks/useTimeslots';

type TabId = 'requests' | 'schedule' | 'pods' | 'checkin';

interface MobileStationLayoutProps {
  pods: Pod[];
  setupRequests: SetupRequest[];
  completedRequests: SetupRequest[];
  operatorName: string;
  operatorMode: OperatorMode;
  onPodClick: (pod: Pod) => void;
  onAcknowledgeRequest?: (requestId: string) => void;
  onCompleteRequest?: (requestId: string) => void;
  onRequestSetupFromTimeslot?: (podId: string, guestName: string, film: string) => void;
  onManageEvents: () => void;
}

function parseTimeToMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

export function MobileStationLayout({
  pods,
  setupRequests,
  completedRequests,
  operatorName,
  operatorMode,
  onPodClick,
  onAcknowledgeRequest,
  onCompleteRequest,
  onRequestSetupFromTimeslot,
  onManageEvents,
}: MobileStationLayoutProps) {
  const [activeTab, setActiveTab] = useState<TabId>('requests');

  const { activeEvent } = useEvents();
  const { reservations } = useTimeslots(activeEvent?.id);

  const pendingCount = setupRequests.filter(r => r.status === 'pending').length;
  const activeCount = setupRequests.filter(r => r.status === 'acknowledged').length;
  const sortedPods = [...pods].sort((a, b) => a.sort_order - b.sort_order);

  const getPodName = useCallback((podId: string) => {
    return pods.find(p => p.id === podId)?.name || 'Unknown Pod';
  }, [pods]);

  // Match completed requests to timeslot assignments to find end times
  // and filter out viewers whose timeslot has expired
  const activeViewers = useMemo(() => {
    const now = new Date();
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    return completedRequests
      .map(req => {
        // Find the timeslot assignment for this pod + guest
        const matchingReservation = reservations.find(
          r => r.guest_name.toLowerCase() === req.guest_name.toLowerCase()
        );
        const assignment = matchingReservation?.assignments.find(
          a => a.pod_id === req.pod_id
        );

        let timeslotEnd: string | null = null;
        if (assignment?.timeslot) {
          const endPart = assignment.timeslot.split('-')[1]; // "HH:MM"
          if (endPart) timeslotEnd = endPart;
        }

        // Check if timeslot has expired (with 5 min grace period)
        if (timeslotEnd) {
          const endMinutes = parseTimeToMinutes(timeslotEnd);
          // Allow 5 min grace after slot ends, then dismiss
          if (nowMinutes > endMinutes + 5) return null;
        }

        return {
          id: req.id,
          guestName: req.guest_name,
          podId: req.pod_id,
          podName: getPodName(req.pod_id),
          experience: req.experience,
          startedAt: req.completed_at || req.created_at,
          timeslotEnd,
          completedBy: req.completed_by || 'Unknown',
        };
      })
      .filter(Boolean) as Array<{
        id: string;
        guestName: string;
        podId: string;
        podName: string;
        experience: string;
        startedAt: string;
        timeslotEnd: string | null;
        completedBy: string;
      }>;
  }, [completedRequests, reservations, getPodName]);

  const [scannerOpen, setScannerOpen] = useState(false);

  const tabs: { id: TabId; label: string; icon: typeof Bell; badge?: number }[] = [
    { id: 'requests', label: 'Requests', icon: Bell, badge: pendingCount > 0 ? pendingCount : undefined },
    { id: 'schedule', label: 'Schedule', icon: CalendarClock },
    { id: 'checkin', label: 'Check-in', icon: KeyRound },
    { id: 'pods', label: 'Pods', icon: List },
  ];

  return (
    <div className="flex flex-col h-[calc(100vh-56px)]">
      {/* Tab Content */}
      <div className="flex-1 overflow-auto pb-20">
        {activeTab === 'requests' && (
          <div className="space-y-3">
            {/* Active Viewers Section */}
            {activeViewers.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-[hsl(var(--status-active))]" />
                  <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
                    {activeViewers.length} active viewer{activeViewers.length !== 1 ? 's' : ''}
                  </p>
                </div>
                {activeViewers.map((viewer) => (
                  <ActiveViewerCard
                    key={viewer.id}
                    guestName={viewer.guestName}
                    podName={viewer.podName}
                    experience={viewer.experience}
                    startedAt={viewer.startedAt}
                    timeslotEnd={viewer.timeslotEnd}
                    completedBy={viewer.completedBy}
                  />
                ))}
              </div>
            )}

            {/* Setup Requests */}
            {setupRequests.length === 0 && activeViewers.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <CheckCircle2 className="w-12 h-12 text-muted-foreground mb-3" />
                <h3 className="text-base font-medium text-foreground mb-1">All clear</h3>
                <p className="text-sm text-muted-foreground">No pending requests</p>
              </div>
            ) : setupRequests.length > 0 ? (
              <>
                <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
                  {pendingCount} pending · {activeCount} in progress
                </p>
                {setupRequests.map((request) => (
                  <Card
                    key={request.id}
                    className={cn(
                      "border",
                      request.status === 'pending'
                        ? "border-[hsl(var(--launch-pending))] bg-[hsl(var(--launch-pending)/0.05)]"
                        : "border-border bg-card"
                    )}
                  >
                    <CardContent className="p-3">
                      <div className="flex items-center gap-2 flex-wrap mb-1">
                        <span className="font-medium text-foreground text-sm">
                          {request.guest_name}
                        </span>
                        <span className="text-muted-foreground text-xs">→</span>
                        <Badge variant="outline" className="text-xs font-medium">
                          {getPodName(request.pod_id)}
                        </Badge>
                        {request.status === 'acknowledged' && (
                          <Badge className="bg-primary/20 text-primary border-0 text-xs">
                            In Progress
                          </Badge>
                        )}
                      </div>

                      {request.experience && (
                        <p className="text-xs text-muted-foreground">
                          {request.experience}
                        </p>
                      )}

                      {request.notes && (
                        <p className="text-xs text-muted-foreground italic mt-0.5">
                          "{request.notes}"
                        </p>
                      )}

                      <div className="text-xs text-muted-foreground mt-1.5">
                        {formatDistanceToNow(new Date(request.requested_at), { addSuffix: true })} · {request.requested_by}
                        {request.acknowledged_by && (
                          <span className="text-primary ml-2">· {request.acknowledged_by}</span>
                        )}
                      </div>

                      {onAcknowledgeRequest && onCompleteRequest && (
                      <div className="flex gap-2 mt-2">
                        {request.status === 'pending' && (
                          <Button
                            size="sm"
                            onClick={() => onAcknowledgeRequest(request.id)}
                            className="flex-1 bg-[hsl(var(--launch-pending))] text-background hover:bg-[hsl(var(--launch-pending))]/90"
                          >
                            <Hand className="w-3.5 h-3.5 mr-1" />
                            On It
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant={request.status === 'pending' ? 'outline' : 'default'}
                          onClick={() => onCompleteRequest(request.id)}
                          className={cn(
                            request.status === 'pending' ? 'flex-1' : 'w-full',
                            request.status === 'acknowledged' && 'bg-primary text-primary-foreground'
                          )}
                        >
                          <Check className="w-3.5 h-3.5 mr-1" />
                          Done
                        </Button>
                      </div>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </>
            ) : null}
          </div>
        )}

        {activeTab === 'schedule' && (
          <TimeslotView
            pods={pods}
            operatorMode={operatorMode}
            onManageEvents={onManageEvents}
          />
        )}

        {activeTab === 'checkin' && (
          <div className="flex flex-col items-center justify-center py-16 text-center gap-4">
            <KeyRound className="w-12 h-12 text-muted-foreground" />
            <h3 className="text-base font-medium text-foreground">Code Check-in</h3>
            <p className="text-sm text-muted-foreground">Enter the guest&apos;s 6-digit booking code to check them in</p>
            <Button onClick={() => setScannerOpen(true)} className="gap-2">
              <KeyRound className="w-4 h-4" /> Open Check-in
            </Button>
            <QrScannerDialog open={scannerOpen} onOpenChange={setScannerOpen} />
          </div>
        )}

        {activeTab === 'pods' && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground uppercase tracking-wider font-medium">
              {pods.length} pods
            </p>
            {sortedPods.map((pod) => (
              <MobilePodCardCompact
                key={pod.id}
                pod={pod}
                onClick={() => onPodClick(pod)}
              />
            ))}
          </div>
        )}
      </div>

      {/* Bottom Tab Bar */}
      <div className="fixed bottom-0 left-0 right-0 z-50 border-t border-border bg-background/80 backdrop-blur-lg">
        <nav className="flex">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={cn(
                  "flex-1 flex flex-col items-center gap-0.5 py-2 relative transition-colors",
                  isActive ? "text-primary" : "text-muted-foreground"
                )}
              >
                <div className="relative">
                  <Icon className="w-5 h-5" />
                  {tab.badge && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[18px] h-[18px] flex items-center justify-center rounded-full bg-[hsl(var(--launch-pending))] text-background text-[10px] font-bold px-1">
                      {tab.badge}
                    </span>
                  )}
                </div>
                <span className="text-[10px] font-medium">{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
