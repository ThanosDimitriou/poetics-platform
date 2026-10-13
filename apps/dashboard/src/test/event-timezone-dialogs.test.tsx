import { describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { EventConfigDialog } from '@/components/EventConfigDialog';
import { MultiDayEventDialog } from '@/components/MultiDayEventDialog';
import { SeriesTimeZoneDialog } from '@/components/SeriesTimeZoneDialog';
import { venueEvent } from './helpers/event-timezone-fixtures';

// Stable empty selections avoid manufacturing refetches during form edits.
const selections = { pods: [], experiences: [], assignedPodIds: [], assignedExperienceIds: [] };

describe('explicit venue time zone configuration', () => {
  it('starts unconfigured and only creates after the operator enters a valid zone', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<EventConfigDialog {...selections} open mode="create" event={null} onOpenChange={vi.fn()} onSave={onSave} />);
    const zone = screen.getByLabelText('Venue time zone');
    expect(zone).toHaveValue('');
    expect(screen.getByText('Venue time zone unconfigured')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Create Event' })).toBeDisabled();
    await userEvent.type(zone, 'Europe/Athens');
    await userEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ time_zone: 'Europe/Athens' }), [], []);
  });

  it('shows legacy events as unconfigured and saves an explicit zone on edit', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(<EventConfigDialog {...selections} open mode="edit" event={venueEvent()} onOpenChange={vi.fn()} onSave={vi.fn()} onUpdate={onUpdate} />);
    expect(screen.getByLabelText('Venue time zone')).toHaveValue('');
    expect(screen.getByText(/Public booking is disabled until/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save Changes' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Venue time zone'), 'America/New_York');
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith('event-1', expect.objectContaining({ time_zone: 'America/New_York' }), [], []);
  });

  it('retains a configured zone when editing a series day', async () => {
    const onUpdate = vi.fn().mockResolvedValue(undefined);
    render(<EventConfigDialog {...selections} open mode="edit" event={venueEvent({ time_zone: 'Asia/Tokyo', series_id: 'series-1', series_name: 'Festival' })} onOpenChange={vi.fn()} onSave={vi.fn()} onUpdate={onUpdate} />);
    expect(screen.getByLabelText('Venue time zone')).toHaveValue('Asia/Tokyo');
    await userEvent.click(screen.getByRole('button', { name: 'Save Changes' }));
    expect(onUpdate).toHaveBeenCalledWith('event-1', expect.objectContaining({ time_zone: 'Asia/Tokyo' }), [], []);
  });

  it.each(['Mars/Olympus', 'EST', '+02:00', 'posix/Europe/Athens'])('blocks invalid zone %s without calling save', async value => {
    const onSave = vi.fn();
    render(<EventConfigDialog {...selections} open mode="create" event={null} onOpenChange={vi.fn()} onSave={onSave} />);
    await userEvent.type(screen.getByLabelText('Venue time zone'), value);
    expect(screen.getByLabelText('Venue time zone')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Invalid venue time zone')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Create Event' }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('requires an explicit series zone and includes it in the multi-day creation payload', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<MultiDayEventDialog open onOpenChange={vi.fn()} onSave={onSave} />);
    await userEvent.type(screen.getByLabelText('Event Series Name'), 'Festival');
    expect(screen.getByRole('button', { name: 'Create 3 Events' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Venue time zone'), 'UTC');
    await userEvent.click(screen.getByRole('button', { name: 'Create 3 Events' }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ name: 'Festival', time_zone: 'UTC' }), [], []);
  });

  it('does not choose a zone from mixed series days and applies an explicit replacement to all days', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<SeriesTimeZoneDialog series={{
      id: 'series-1', name: 'Festival', dateRange: { start: new Date(), end: new Date() },
      events: [venueEvent({ time_zone: 'Europe/Athens' }), venueEvent({ id: 'event-2' })],
    }} onClose={onClose} onSave={onSave} />);
    expect(screen.getByLabelText('Venue time zone')).toHaveValue('');
    expect(screen.getByText(/different or unconfigured zones/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply to All Days' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText('Venue time zone'), 'Europe/London');
    await userEvent.click(screen.getByRole('button', { name: 'Apply to All Days' }));
    expect(onSave).toHaveBeenCalledExactlyOnceWith('series-1', 'Europe/London');
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
  });

  it('keeps the series dialog open if saving fails', async () => {
    const onClose = vi.fn();
    render(<SeriesTimeZoneDialog series={{
      id: 'series-1', name: 'Festival', dateRange: { start: new Date(), end: new Date() },
      events: [venueEvent({ time_zone: 'Europe/Athens' })],
    }} onClose={onClose} onSave={vi.fn().mockRejectedValue(new Error('Database unavailable'))} />);
    await userEvent.click(screen.getByRole('button', { name: 'Apply to All Days' }));
    expect(await screen.findByText('Could not save the series time zone. Please try again.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apply to All Days' })).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
  });
});
