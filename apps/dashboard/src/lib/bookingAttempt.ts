interface Attempt { fingerprint: string; key: string }
const memory = new Map<string, Attempt>();
const storageKey = (token: string) => `poetics:booking-attempt:${encodeURIComponent(token)}`;

/** Retain the logical attempt across lost responses/reloads without storing PII. */
export async function bookingAttemptKey(token: string, details: Record<string, unknown>): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(details));
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const fingerprint = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  const key = storageKey(token);
  let previous = memory.get(key);
  try {
    const stored = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (typeof stored?.fingerprint === 'string' && typeof stored?.key === 'string') previous = stored;
  } catch { /* In-memory retries still work with restricted storage. */ }
  if (previous?.fingerprint === fingerprint) return previous.key;
  const attempt = { fingerprint, key: crypto.randomUUID() };
  memory.set(key, attempt);
  try { sessionStorage.setItem(key, JSON.stringify(attempt)); } catch { /* Keep the memory fallback. */ }
  return attempt.key;
}

export function clearBookingAttempt(token: string): void {
  const key = storageKey(token);
  memory.delete(key);
  try { sessionStorage.removeItem(key); } catch { /* Restricted storage. */ }
}
