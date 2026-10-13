import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QrScannerDialog } from '@/components/QrScannerDialog';
import { OfflineScopeProvider } from '@/hooks/useOfflineScope';
import { cacheActivePins, getOfflineQueue, type OfflineScope } from '@/lib/offlineQueue';
const auth = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { auth } }));

vi.mock('html5-qrcode', () => ({ Html5Qrcode: class { start() { return Promise.resolve(); } stop() { return Promise.resolve(); } } }));
vi.mock('sonner', () => ({ toast: { success: vi.fn() } }));
const scope = { organizationId: 'org-a', userId: 'alice' };
const renderScanner = (value: OfflineScope = scope) => render(<OfflineScopeProvider value={value}><QrScannerDialog open onOpenChange={vi.fn()} /></OfflineScopeProvider>);
async function submit() {
  const user = userEvent.setup();
  await user.click(screen.getByRole('button', { name: 'Enter Code' }));
  await user.type(screen.getByPlaceholderText('123456'), '123456');
  await user.click(screen.getByRole('button', { name: 'Check In' }));
}

describe('offline guest check-in screen', () => {
  beforeEach(() => {
    localStorage.clear();
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: scope.userId }, access_token: 'local-token' } }, error: null });
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: false });
    cacheActivePins(scope, [{ bookingId: 'booking-a', pin: '123456', eventId: 'event-a', guestName: 'Offline Guest', isCheckedIn: false, expiresAt: new Date(Date.now() + 3600_000).toISOString() }]);
  });
  afterEach(() => { vi.restoreAllMocks(); Object.defineProperty(navigator, 'onLine', { configurable: true, value: true }); });

  it('validates cached pass and explicitly shows pending server confirmation', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    renderScanner(); await submit();
    expect(await screen.findByText('Saved Offline — Pending Sync')).toBeInTheDocument();
    expect(screen.getByText('Offline Guest')).toBeInTheDocument();
    expect(getOfflineQueue(scope)[0]).toMatchObject({ entityId: 'booking-a', type: 'guest_checkin' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('cannot use a cached pass from another organization', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderScanner({ ...scope, organizationId: 'org-b' }); await submit();
    expect(await screen.findByText(/Pass not found in this organization/)).toBeInTheDocument();
    expect(getOfflineQueue(scope)).toEqual([]);
    expect(error).toHaveBeenCalledWith('Check-in failed:', expect.any(Error));
  });

  it('shows failed storage rather than a successful check-in', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('Full', 'QuotaExceededError'); });
    renderScanner(); await submit();
    expect(await screen.findByText(/Offline storage is unavailable/)).toBeInTheDocument();
    expect(screen.queryByText('Saved Offline — Pending Sync')).not.toBeInTheDocument();
    expect(getOfflineQueue(scope)).toEqual([]);
    expect(error).toHaveBeenCalled();
  });

  it('uses the verified cache after WAN failure even while the LAN is online', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    renderScanner(); await submit();
    expect(await screen.findByText('Saved Offline — Pending Sync')).toBeInTheDocument();
    expect(getOfflineQueue(scope)).toHaveLength(1);
  });

  it('never falls back to cached admission after an explicit authorization rejection', async () => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ error: 'Unauthorized (network request failed)' }), { status: 401 }));
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderScanner(); await submit();
    expect(await screen.findByText('Unauthorized (network request failed)')).toBeInTheDocument();
    expect(getOfflineQueue(scope)).toHaveLength(0);
    expect(logged).toHaveBeenCalled();
  });
});
