export function schedulingErrorMessage(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
  if (code === '23505') return 'That slot is occupied or blocked. The schedule change was not saved.';
  if (code === '40001' || code === 'PGRST116') return 'The schedule changed. Review the refreshed schedule and try again.';
  if (code === '42501') return 'You do not have permission to edit this event’s schedule.';
  return error instanceof Error ? error.message : 'Could not save the schedule change. Please try again.';
}
