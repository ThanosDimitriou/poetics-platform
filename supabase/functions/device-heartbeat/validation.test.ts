import { validateHeartbeat } from './validation.ts';
function assert(value: unknown): asserts value { if (!value) throw new Error('Assertion failed'); }
Deno.test('valid heartbeat and partial compatibility payloads are accepted', () => {
  assert(validateHeartbeat({ playback_state: 'paused', battery_percent: 80, playback_position_seconds: 10, is_charging: false }) === null);
  assert(validateHeartbeat({}) === null);
});
Deno.test('unknown playback states cannot reach durable telemetry', () => {
  for (const state of ['occupied', '<script>', null, 42, {}]) assert(validateHeartbeat({ playback_state: state }) === 'Invalid playback_state');
});
Deno.test('malformed and out-of-range telemetry is rejected before writes', () => {
  for (const body of [null, [], { battery_percent: 101 }, { playback_position_seconds: -1 },
    { telemetry_seq: 1.5 }, { temperature_celsius: Infinity }, { is_charging: 'true' },
    { subtitle_tracks: [{}] }, { current_experience_id: 'not-an-id' }]) assert(validateHeartbeat(body) !== null);
});
