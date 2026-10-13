/** Match the database's IANA-name/UTC policy, never the operator's browser zone. */
export function normalizeEventTimeZone(value: string): string | null {
  const zone = value.trim();
  if (!zone || (zone !== 'UTC' && !zone.includes('/')) || /^(posix|right)\//i.test(zone)) return null;
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export function validateEventTimeZone(value: string | null): string | null {
  if (value === null) return null; // Historical/unconfigured events stay unconfigured.
  const zone = normalizeEventTimeZone(value);
  if (!zone) throw new Error('Choose a valid IANA venue time zone, such as Europe/Athens, or UTC.');
  return zone;
}
