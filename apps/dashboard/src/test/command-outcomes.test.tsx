import { act, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CommandOutcomesProvider, type CommandOutcome } from '@/hooks/useCommandOutcomes';
import { CommandOutcomeStatus } from '@/components/CommandOutcomeStatus';

const mocks = vi.hoisted(() => ({ from: vi.fn(), eq: vi.fn(), select: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from: mocks.from } }));
vi.mock('@/hooks/useOrganization', () => ({ useOrganizationId: () => 'org-a' }));
vi.mock('@/hooks/useSharedRealtimeChannel', () => ({ useSharedRealtimeChannel: vi.fn() }));
let row: CommandOutcome;
let serverError: { message: string } | null;

describe('operator-visible device command outcomes', () => {
  beforeEach(() => {
    vi.clearAllMocks(); serverError = null;
    row = { id: 'command-a', device_id: 'device-a', command: 'launch', status: 'queued', error: null,
      requested_at: new Date().toISOString(), expires_at: new Date(Date.now() + 45_000).toISOString() };
    const query = { select: mocks.select.mockReturnThis(), eq: mocks.eq.mockReturnThis(),
      gte: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(),
      then: (resolve: (value: unknown) => void) => resolve({ data: serverError ? null : [{ ...row }], error: serverError }),
    };
    mocks.from.mockReturnValue(query);
  });
  const mount = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
    <CommandOutcomesProvider><CommandOutcomeStatus deviceId="device-a" /></CommandOutcomesProvider>
  </QueryClientProvider>);

  it('shows failed media commands using explicitly tenant-scoped reads', async () => {
    row.status = 'failed'; row.error = 'Video not found';
    mount();
    expect(await screen.findByText('launch failed: Video not found')).toBeInTheDocument();
    expect(mocks.eq).toHaveBeenCalledWith('organization_id', 'org-a');
  });
  it('shows an unconfirmed timeout without inventing a failed outcome from cached queued state', async () => {
    row.expires_at = new Date(Date.now() - 1000).toISOString();
    mount();
    expect(await screen.findByText(/launch delivery unconfirmed — deadline passed/)).toBeInTheDocument();
  });
  it('shows a durable expired outcome separately from an unconfirmed timeout', async () => {
    row.status = 'expired';
    mount();
    expect(await screen.findByText(/launch expired — check headset state/)).toBeInTheDocument();
  });
  it('refreshes from queued to an actual durable acknowledgement', async () => {
    mount();
    expect(await screen.findByText(/awaiting headset acknowledgement/)).toBeInTheDocument();
    await act(async () => { row.status = 'ack'; window.dispatchEvent(new Event('poetics:command_queued')); });
    expect(await screen.findByText('launch acknowledged by headset')).toBeInTheDocument();
  });
  it('reports unavailable status instead of treating a rejected read as success', async () => {
    serverError = { message: 'Denied' };
    mount();
    expect(await screen.findByText(/Command status unavailable/)).toBeInTheDocument();
  });
});
