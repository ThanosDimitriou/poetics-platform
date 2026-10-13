import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'sonner';
import { TimelineView } from '@/components/TimelineView';
import type { Pod } from '@/types/pod';
import { mockPod } from './fixtures';

vi.mock('sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('@/hooks/usePodCountdown', () => ({ usePodCountdown: () => null }));

const reservation = {
  id: 'res-1', event_id: 'event-1', guest_name: 'Alice', film: '', created_at: '',
  assignments: [{ id: 'assignment-1', reservation_id: 'res-1', pod_id: 'pod-1', timeslot: '10:00-10:30', ticket_price: 15, revision: 4 }],
};
function props() {
  vi.clearAllMocks();
  return {
    pods: [mockPod() as unknown as Pod],
    config: { startTime: '10:00', endTime: '11:00', slotDurationMinutes: 30, defaultTicketPrice: 15 },
    reservations: [reservation], blockedSlots: [], experiences: [], isCentralMode: true,
    onAssignmentChange: vi.fn().mockResolvedValue(undefined), onUpdateReservation: vi.fn().mockResolvedValue(undefined),
    onDeleteReservation: vi.fn().mockResolvedValue(undefined), onAddReservation: vi.fn().mockResolvedValue({ id: 'new-reservation' }),
    onMoveAssignment: vi.fn().mockResolvedValue(undefined), onBlockSlot: vi.fn().mockResolvedValue(undefined), onUnblockSlot: vi.fn().mockResolvedValue(undefined),
  };
}

describe('visible scheduling failures at user-action boundaries', () => {
  it('failed unassignment keeps the editor open and shows a stale-schedule error', async () => {
    const callbacks = props();
    callbacks.onAssignmentChange.mockRejectedValue({ code: '40001', message: 'Schedule changed' });
    render(<TimelineView {...callbacks} />);
    await userEvent.click(screen.getByText('Alice'));
    await userEvent.click(screen.getByRole('button', { name: 'Unassign' }));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('The schedule changed. Review the refreshed schedule and try again.');
    expect(screen.getByRole('button', { name: 'Unassign' })).toBeInTheDocument();
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });

  it('failed deletion keeps the editor open instead of implying success', async () => {
    const callbacks = props();
    callbacks.onDeleteReservation.mockRejectedValue({ code: '42501' });
    render(<TimelineView {...callbacks} />);
    await userEvent.click(screen.getByText('Alice'));
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    expect(toast.error).toHaveBeenCalledExactlyOnceWith('You do not have permission to edit this event’s schedule.');
    expect(screen.getByRole('button', { name: 'Delete' })).toBeInTheDocument();
  });

  it('a drag capacity rejection shows an error without a fallback delete/reinsert', async () => {
    const callbacks = props();
    callbacks.onMoveAssignment.mockRejectedValue({ code: '23505' });
    render(<TimelineView {...callbacks} />);
    const source = screen.getByText('Alice').closest('[draggable]')!;
    const destinationRow = screen.getByText('10:30').parentElement!;
    fireEvent.dragStart(source, { dataTransfer: { effectAllowed: 'move' } });
    fireEvent.drop(destinationRow.children[1], { dataTransfer: {} });
    await waitFor(() => expect(toast.error).toHaveBeenCalledExactlyOnceWith('That slot is occupied or blocked. The schedule change was not saved.'));
    expect(callbacks.onMoveAssignment).toHaveBeenCalledExactlyOnceWith('res-1', 'pod-1', 'pod-1', '10:30-11:00');
    expect(callbacks.onAssignmentChange).not.toHaveBeenCalled();
    expect(screen.getByText('Alice')).toBeInTheDocument();
  });
});
