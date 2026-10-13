import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PodDetailSheet } from '@/components/PodDetailSheet';
import { DevicesPage } from '@/components/DevicesPage';
import type { Pod } from '@/types/pod';

const mocks = vi.hoisted(() => ({ toast: vi.fn(), updatePod: vi.fn(), pods: [] as Pod[] }));
vi.mock('@/hooks/use-toast', () => ({ useToast: () => ({ toast: mocks.toast }) }));
vi.mock('@/hooks/useOrganization', () => ({ useOrganizationId: () => 'org-1' }));
vi.mock('@/hooks/usePods', () => ({ usePods: () => ({ pods: mocks.pods, updatePod: mocks.updatePod, getNextPodCode: () => 'P01', addPod: vi.fn(), deletePod: vi.fn() }) }));
vi.mock('@/hooks/usePodPlayback', () => ({ usePodPlayback: () => null }));
vi.mock('@/hooks/usePodDevices', () => ({ usePodDevice: () => null }));
vi.mock('@/hooks/useExperiences', () => ({ useExperiences: () => ({ activeExperiences: [], addExperience: vi.fn() }) }));
vi.mock('@/components/PodDeviceBadge', () => ({ PodDeviceBadge: () => null }));
vi.mock('@/components/ExperienceSelect', () => ({ ExperienceSelect: () => null }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: {
  from: () => ({ select: () => { const query = { is: () => query, eq: () => Promise.resolve({ data: [], error: null }) }; return query; } }),
  channel: () => { const channel = { on: () => channel, subscribe: () => channel }; return channel; },
  removeChannel: vi.fn(),
} }));

const pod = {
  id: 'pod-editor', name: 'Pod Editor', selected_experience: 'Genesis', status: 'Active',
  notes: 'Original notes', updated_at: new Date().toISOString(), pod_code: 'P01',
} as Pod;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.pods = [pod];
});

describe('pod editors persistence', () => {
  it('waits for save, contains rejection and retains the sheet draft for retry', async () => {
    let reject!: (error: Error) => void;
    const update = vi.fn().mockImplementationOnce(() => new Promise<void>((_, fail) => { reject = fail; })).mockResolvedValue(undefined);
    const onOpenChange = vi.fn();
    render(<PodDetailSheet pod={pod} open onOpenChange={onOpenChange} onUpdate={update} operatorName="Operator" operatorMode="central" />);
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Keep my draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(update).toHaveBeenCalledWith(pod.id, { notes: 'Keep my draft', updated_by: 'Operator' });
    await act(async () => { reject(new Error('save denied')); });
    expect(onOpenChange).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Notes')).toHaveValue('Keep my draft');
    expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ variant: 'destructive' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it('does not claim server synchronization when a safe metadata save resolves', async () => {
    const onOpenChange = vi.fn();
    render(<PodDetailSheet pod={pod} open onOpenChange={onOpenChange} onUpdate={vi.fn().mockResolvedValue(undefined)} operatorName="Operator" operatorMode="central" />);
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Queueable notes' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    // usePods owns the persisted-vs-queued notification; the editor adds no false success.
    expect(mocks.toast).not.toHaveBeenCalled();
  });

  it('retains the sheet draft across an optimistic update followed by rollback', async () => {
    let reject!: (error: Error) => void;
    const update = vi.fn(() => new Promise<void>((_, fail) => { reject = fail; }));
    const onOpenChange = vi.fn();
    const props = { open: true, onOpenChange, onUpdate: update, operatorName: 'Operator', operatorMode: 'central' as const };
    const { rerender } = render(<PodDetailSheet {...props} pod={pod} />);
    fireEvent.change(screen.getByLabelText('Notes'), { target: { value: 'Preserve through rollback' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    rerender(<PodDetailSheet {...props} pod={{ ...pod, notes: 'Preserve through rollback' }} />);
    await act(async () => { reject(new Error('save denied')); });
    rerender(<PodDetailSheet {...props} pod={{ ...pod }} />);
    expect(screen.getByLabelText('Notes')).toHaveValue('Preserve through rollback');
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeEnabled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('contains inline rename rejection and does not erase the rename draft', async () => {
    mocks.updatePod.mockRejectedValue(new Error('rename denied'));
    render(<DevicesPage />);
    await screen.findByText('Pod Editor');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '' }));
    await user.click(screen.getByRole('menuitem', { name: 'Rename pod' }));
    const input = screen.getByDisplayValue('Pod Editor');
    fireEvent.change(input, { target: { value: 'Retained rename' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pod name could not be saved', variant: 'destructive' })));
    expect(screen.getByDisplayValue('Retained rename')).toBeInTheDocument();
  });

  it('keeps details dialog open when the pod update rejects', async () => {
    mocks.updatePod.mockRejectedValue(new Error('details denied'));
    render(<DevicesPage />);
    await screen.findByText('Pod Editor');
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: '' }));
    await user.click(screen.getByRole('menuitem', { name: 'Edit details' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => expect(mocks.toast).toHaveBeenCalledWith(expect.objectContaining({ title: 'Pod details could not be saved', variant: 'destructive' })));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
