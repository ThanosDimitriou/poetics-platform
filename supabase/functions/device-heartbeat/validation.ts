const states = new Set(['idle', 'loading', 'playing', 'paused', 'finished', 'error']);
export function validateHeartbeat(body: unknown): string | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'Heartbeat must be an object';
  const value = body as Record<string, unknown>;
  if (value.playback_state !== undefined && (typeof value.playback_state !== 'string' || !states.has(value.playback_state))) return 'Invalid playback_state';
  for (const field of ['playback_position_seconds', 'playback_duration_seconds', 'playback_position_ms', 'playback_duration_ms', 'telemetry_seq', 'device_monotonic_ms']) {
    const number = value[field];
    if (number != null && (typeof number !== 'number' || !Number.isSafeInteger(number) || number < 0)) return `Invalid ${field}`;
  }
  if (value.battery_percent != null && (typeof value.battery_percent !== 'number' || !Number.isInteger(value.battery_percent) || value.battery_percent < 0 || value.battery_percent > 100)) return 'Invalid battery_percent';
  if (value.temperature_celsius != null && (typeof value.temperature_celsius !== 'number' || !Number.isFinite(value.temperature_celsius) || value.temperature_celsius < -50 || value.temperature_celsius > 150)) return 'Invalid temperature_celsius';
  if (value.is_charging != null && typeof value.is_charging !== 'boolean') return 'Invalid is_charging';
  if (value.current_experience_id != null && (typeof value.current_experience_id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value.current_experience_id))) return 'Invalid current_experience_id';
  if (value.boot_id != null && (typeof value.boot_id !== 'string' || value.boot_id.length > 200)) return 'Invalid boot_id';
  if (value.subtitle_tracks != null && (!Array.isArray(value.subtitle_tracks) || value.subtitle_tracks.length > 100 || value.subtitle_tracks.some(track => typeof track !== 'string' || track.length > 200))) return 'Invalid subtitle_tracks';
  return null;
}
