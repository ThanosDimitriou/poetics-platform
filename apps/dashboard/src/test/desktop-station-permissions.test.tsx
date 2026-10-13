import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { TooltipProvider } from '@/components/ui/tooltip';
import { OrganizationProvider, useOrganizationId } from '@/hooks/useOrganization';
import { Dashboard } from '@/pages/Dashboard';
import type { OperatorMode, Pod, SetupRequest } from '@/types/pod';
import { venueEvent } from './helpers/event-timezone-fixtures';
import { mockPod } from './fixtures';

const mocks = vi.hoisted(() => ({
  updatePod: vi.fn(), updatePosition: vi.fn(), saveDimensions: vi.fn(), mutation: vi.fn(),
  acknowledge: vi.fn(), complete: vi.fn(), cancel: vi.fn(), autoAssign: vi.fn(), autoClear: vi.fn(),
  protectedMount: vi.fn(), scope: vi.fn(), toast: vi.fn(), alertSound: vi.fn(), from: vi.fn(),
  timeslotScope: vi.fn(),
}));

const pods = [mockPod({ name: 'Pod Alpha', notes: 'Read-only venue notes' }) as unknown as Pod];
const today = new Date();
const event = venueEvent({
  event_date: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`,
  name: 'Today at the venue', time_zone: 'Europe/Athens', start_time: '10:00', end_time: '11:00',
});
const events = [event, { ...event, id: 'other-event', name: 'Another venue day', is_active: false }];
const experiences = [];
const reservations = [{
  id: 'res-1', event_id: event.id, guest_name: 'Scheduled Guest', film: '', created_at: '',
  assignments: [{ id: 'a-1', reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '10:00-10:30', ticket_price: 10, revision: 1 }],
}];
const requests = [{
  id: 'setup-1', pod_id: 'pod-1', guest_name: 'Setup Guest', status: 'pending',
  requested_at: new Date().toISOString(), requested_by: 'Admin', experience: null, notes: null,
  acknowledged_at: null, acknowledged_by: null, completed_at: null, completed_by: null,
} as SetupRequest];
const getFilteredPods = (all: Pod[]) => all;

vi.mock('@/hooks/use-mobile', () => ({ useIsMobile: () => false }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/hooks/useNotificationSound', () => ({ useNotificationSound: () => ({ playAlertSound: mocks.alertSound }) }));
vi.mock('@/hooks/usePods', () => ({ usePods: () => {
  mocks.scope(useOrganizationId());
  return { pods, loading: false, isConnected: true, hasPendingUpdates: false, updatePod: mocks.updatePod };
} }));
vi.mock('@/hooks/useSetupRequests', () => ({ useSetupRequests: () => ({
  requests, completedRequests: [], getRequestsForPod: () => requests,
}) }));
vi.mock('@/hooks/useSetupRequestActions', () => ({ useSetupRequestActions: () => ({
  setupRequestPod: null, handleAcknowledgeRequest: mocks.acknowledge,
  handleCompleteRequest: mocks.complete, handleCancelRequest: mocks.cancel,
}) }));
vi.mock('@/hooks/useEvents', () => ({
  getComputedStatus: () => 'active',
  useEvents: () => ({ events, activeEvent: event, eventDates: [today], series: [], standalone: events, loading: false, setActiveEvent: mocks.mutation }),
}));
vi.mock('@/hooks/useTimeslots', () => ({ useTimeslots: (eventId: string) => {
  mocks.timeslotScope(eventId);
  return {
  reservations: eventId === event.id ? reservations : [], blockedSlots: [], loading: false,
  addReservation: mocks.mutation, updateReservation: mocks.mutation, deleteReservation: mocks.mutation,
  setTimeslotAssignment: mocks.mutation, updateAssignmentPrice: mocks.mutation,
  moveAssignment: mocks.mutation, blockSlot: mocks.mutation, unblockSlot: mocks.mutation,
}; } }));
vi.mock('@/hooks/useEventPods', () => ({ useEventPods: () => ({ getFilteredPods, isAllPods: true, podCount: 1 }) }));
vi.mock('@/hooks/useEventExperiences', () => ({ useEventExperiences: () => ({ assignedExperienceIds: [] }) }));
vi.mock('@/hooks/useExperiences', () => ({ useExperiences: () => ({ experiences, activeExperiences: experiences, addExperience: mocks.mutation }) }));
vi.mock('@/hooks/usePodDevices', () => ({ usePodDevices: () => ({ byPodId: {} }), usePodDevice: () => null }));
vi.mock('@/hooks/usePodPlayback', () => ({ usePodPlayback: () => null }));
vi.mock('@/hooks/usePodCountdown', () => ({ usePodCountdown: () => null }));
vi.mock('@/hooks/useAutoExperienceAssign', () => ({ useAutoExperienceAssign: (options: unknown) => mocks.autoAssign(options) }));
vi.mock('@/hooks/useAutoClearExpiredLaunch', () => ({ useAutoClearExpiredLaunch: (options: unknown) => mocks.autoClear(options) }));
vi.mock('@/hooks/usePodActions', () => ({ usePodActions: () => ({ handleUpdatePosition: mocks.updatePosition, handleClearPod: mocks.mutation, handleLaunchFromTimeslot: mocks.mutation }) }));
vi.mock('@/hooks/useFloorDimensions', () => ({ AREA_PER_POD_M2: 2.5, useFloorDimensions: () => ({ dimensions: { widthM: 8, lengthM: 5 }, save: mocks.saveDimensions, isSaving: false }) }));
vi.mock('@/lib/exportFloorMap', () => ({ exportFloorMapPng: vi.fn(), exportFloorMapPdf: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  auth: { getUser: () => Promise.resolve({ data: { user: null } }) }, from: mocks.from,
} }));
vi.mock('html5-qrcode', () => ({ Html5Qrcode: vi.fn(() => ({ start: vi.fn().mockResolvedValue(undefined), stop: vi.fn().mockResolvedValue(undefined) })) }));
// Keep actual Header/scanner, scheduling grid, floor markers and detail sheet.
// Unrelated telemetry chrome and protected pages are spies: routing must keep
// restricted page implementations from mounting at all for station users.
vi.mock('@/components/RealtimeHealthIndicator', () => ({ RealtimeHealthIndicator: () => null }));
vi.mock('@/components/PodOverviewSidebar', () => ({ PodOverviewSidebar: () => null }));
vi.mock('@/components/ControlCenterPage', () => ({ ControlCenterPage: () => { mocks.protectedMount('control'); return <h1>Admin Control Center</h1>; } }));
vi.mock('@/components/EventsManager', () => ({ EventsManager: () => { mocks.protectedMount('events'); return <h1>Admin Events</h1>; } }));
vi.mock('@/components/ExperiencesManager', () => ({ ExperiencesManager: () => { mocks.protectedMount('experiences'); return <h1>Admin Experiences</h1>; } }));
vi.mock('@/components/DevicesPage', () => ({ DevicesPage: () => { mocks.protectedMount('devices'); return <h1>Admin Devices</h1>; } }));
vi.mock('@/pages/ReportsPage', () => ({ ReportsPage: () => { mocks.protectedMount('reports'); return <h1>Owner Reports</h1>; } }));

function LocationProbe() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}
async function setup(path: string, role: 'station_manager' | 'admin' | 'super_admin' = 'station_manager', mode: OperatorMode = 'station', owner = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const props = { operatorName: 'Desktop Operator', operatorMode: mode, allowedRole: role, organizationId: 'org-one', userId: 'user-one', onLogout: vi.fn(), isPlatformOwner: owner };
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>
      <OrganizationProvider value="org-one"><TooltipProvider>
        <MemoryRouter initialEntries={[path]} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          {children}<LocationProbe />
        </MemoryRouter>
      </TooltipProvider></OrganizationProvider>
    </QueryClientProvider>
  );
  const rendered = render(<Dashboard {...props} />, { wrapper });
  // Cold lazy-view imports can exceed findBy's one-second default during the
  // full parallel suite. Await the actual import boundary, not a fixed delay.
  await act(() => vi.dynamicImportSettled());
  return { ...rendered, props };
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  mocks.from.mockImplementation(() => { throw new Error('Unexpected database call in role rendering test'); });
});

describe('desktop station role permissions', () => {
  it.each(['station', 'central'] as const)('station role stays read-only with %s mode while check-in and setup actions remain available', async mode => {
    await setup('/app/timeslots', 'station_manager', mode);
    const guest = await screen.findByText('Scheduled Guest');
    expect(guest.closest('[draggable]')).toHaveAttribute('draggable', 'false');
    fireEvent.dragStart(guest.closest('[draggable]')!, { dataTransfer: { effectAllowed: 'move' } });
    fireEvent.drop(screen.getByText('10:30').parentElement!.children[1], { dataTransfer: {} });
    await userEvent.click(guest);
    expect(screen.queryByText('Edit Slot')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Guest name')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Booking Link' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'On It' }));
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(mocks.acknowledge).toHaveBeenCalledExactlyOnceWith('setup-1');
    expect(mocks.complete).toHaveBeenCalledExactlyOnceWith('setup-1');
    await userEvent.click(screen.getByRole('button', { name: 'Check-in' }));
    expect(await screen.findByRole('dialog', { name: 'Guest Check-in' })).toBeInTheDocument();
    await userEvent.click(screen.getByText('Enter Code'));
    expect(screen.getByPlaceholderText('123456')).toBeInTheDocument();
    expect(mocks.mutation).not.toHaveBeenCalled();
    expect(mocks.scope).toHaveBeenCalledWith('org-one');
    expect(mocks.autoAssign).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
    expect(mocks.autoClear).toHaveBeenLastCalledWith(expect.objectContaining({ enabled: false }));
  });

  it.each(['control', 'events', 'experiences', 'devices', 'reports'])('rejects direct station navigation to /app/%s before the page mounts', async route => {
    await setup(`/app/${route}`);
    await screen.findByText('Scheduled Guest');
    await waitFor(() => expect(screen.getByTestId('location')).toHaveTextContent('/app/timeslots'));
    expect(mocks.protectedMount).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Control Center' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Events' })).not.toBeInTheDocument();
  });

  it('ignores an admin-only saved layout for a station session', async () => {
    localStorage.setItem('poetics_layout_mode', 'control');
    await setup('/app');
    await screen.findByText('Scheduled Guest');
    expect(screen.getByTestId('location')).toHaveTextContent('/app/timeslots');
    expect(mocks.protectedMount).not.toHaveBeenCalled();
  });

  it('lets station operators inspect another event without changing the shared active event', async () => {
    // cmdk scrolls the selected option; jsdom has no scrolling/layout API.
    const originalScroll = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    const scrollIntoView = vi.fn();
    Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scrollIntoView });
    onTestFinished(() => {
      if (originalScroll) Object.defineProperty(Element.prototype, 'scrollIntoView', originalScroll);
      else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
    });
    await setup('/app/timeslots');
    await screen.findByText('Scheduled Guest');
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: /Another venue day/ }));
    expect(screen.getByRole('heading', { name: 'Another venue day' })).toBeInTheDocument();
    expect(mocks.timeslotScope).toHaveBeenLastCalledWith('other-event');
    expect(mocks.mutation).not.toHaveBeenCalled();
    expect(screen.queryByText('Scheduled Guest')).not.toBeInTheDocument();
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('opens read-only pod details from the station floor map without position or notes editing', async () => {
    await setup('/app/floor-map');
    const marker = await screen.findByRole('heading', { name: 'Pod Alpha', level: 4 });
    expect(screen.queryByRole('button', { name: 'Lock Positions' })).not.toBeInTheDocument();
    expect(screen.queryByText('Width (m)')).not.toBeInTheDocument();
    fireEvent.mouseDown(marker);
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await userEvent.click(marker);
    const sheet = await screen.findByRole('dialog', { name: 'Pod Alpha' });
    expect(within(sheet).getByText('Read-only venue notes')).toBeInTheDocument();
    expect(within(sheet).queryByRole('textbox')).not.toBeInTheDocument();
    expect(within(sheet).queryByRole('combobox')).not.toBeInTheDocument();
    expect(within(sheet).queryByRole('button', { name: 'Save Changes' })).not.toBeInTheDocument();
    expect(mocks.updatePosition).not.toHaveBeenCalled();
    expect(mocks.updatePod).not.toHaveBeenCalled();
  });

  it.each(['admin', 'super_admin'] as const)('keeps %s scheduling editors and drag assignment available', async role => {
    await setup('/app/timeslots', role, 'central');
    const guest = await screen.findByText('Scheduled Guest');
    expect(guest.closest('[draggable]')).toHaveAttribute('draggable', 'true');
    expect(screen.getByPlaceholderText('Guest name')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
    await userEvent.click(guest);
    expect(screen.getByText('Edit Slot')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unassign' })).toBeInTheDocument();
  });

  it('keeps hidden platform-owner control access', async () => {
    await setup('/app/control', 'station_manager', 'central', true);
    expect(await screen.findByRole('heading', { name: 'Admin Control Center' })).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('/app/control');
    expect(screen.getByRole('button', { name: 'Reports' })).toBeInTheDocument();
  });

  it('disables existing floor positioning immediately when role permission is revoked', async () => {
    const { rerender, props } = await setup('/app/floor-map', 'admin', 'central');
    await userEvent.click(await screen.findByRole('button', { name: 'Lock Positions' }));
    await userEvent.click(screen.getByRole('heading', { name: 'Pod Alpha', level: 4 }));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(mocks.updatePosition).toHaveBeenCalledOnce();
    mocks.updatePosition.mockClear();
    rerender(<Dashboard {...props} allowedRole="station_manager" />);
    expect(screen.queryByRole('button', { name: 'Positioning Mode' })).not.toBeInTheDocument();
    expect(screen.queryByText('Width (m)')).not.toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    expect(mocks.updatePosition).not.toHaveBeenCalled();
  });
});
