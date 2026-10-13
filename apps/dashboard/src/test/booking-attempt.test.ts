import { webcrypto } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookingAttemptKey, clearBookingAttempt } from '@/lib/bookingAttempt';

const details = { guest_name: 'Guest', guest_email: 'guest@example.test', experience_id: 'exp-a', timeslot: '10:00-10:20' };
describe('booking retry identity', () => {
  beforeEach(() => { vi.stubGlobal('crypto', webcrypto); sessionStorage.clear(); clearBookingAttempt('token-a'); });
  afterEach(() => vi.unstubAllGlobals());
  it('keeps the same key for a lost-response retry and stores no guest details', async () => {
    const first = await bookingAttemptKey('token-a', details);
    expect(await bookingAttemptKey('token-a', details)).toBe(first);
    expect(sessionStorage.getItem('poetics:booking-attempt:token-a')).not.toContain('guest@example.test');
  });
  it('uses a different key for changed selections or a different booking token', async () => {
    const first = await bookingAttemptKey('token-a', details);
    expect(await bookingAttemptKey('token-a', { ...details, timeslot: '10:20-10:40' })).not.toBe(first);
    expect(await bookingAttemptKey('token-b', details)).not.toBe(first);
  });
  it('clears confirmed/expired attempts so an intentional new booking can proceed', async () => {
    const first = await bookingAttemptKey('token-a', details);
    clearBookingAttempt('token-a');
    expect(await bookingAttemptKey('token-a', details)).not.toBe(first);
  });
});
