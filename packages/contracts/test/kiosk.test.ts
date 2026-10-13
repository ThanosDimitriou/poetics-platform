import { describe, expect, it } from 'vitest';
import { HeartbeatResponseSchema, KioskConfigSchema } from '../src/schemas';

describe('kiosk wake contract', () => {
  it('preserves partial telemetry failure without rejecting the command response', () => {
    const response = HeartbeatResponseSchema.parse({ ok: true, pending_commands: [], telemetry_persisted: false, telemetry_error: 'telemetry_write_failed' });
    expect(response.telemetry_persisted).toBe(false);
    expect(response.telemetry_error).toBe('telemetry_write_failed');
  });
  it('accepts disabled responses without media', () => {
    expect(KioskConfigSchema.safeParse({ enabled: false }).success).toBe(true);
  });
  it('requires both playable identity and nonblank filename when enabled', () => {
    for (const input of [
      { enabled: true },
      { enabled: true, experience_id: '10000000-0000-4000-8000-000000000001' },
      { enabled: true, video_file_name: 'video.mp4' },
      { enabled: true, experience_id: '10000000-0000-4000-8000-000000000001', video_file_name: '   ' },
    ]) expect(KioskConfigSchema.safeParse(input).success).toBe(false);
  });
  it('accepts a fully playable staged response', () => {
    expect(KioskConfigSchema.safeParse({ enabled: true, source: 'staged',
      experience_id: '10000000-0000-4000-8000-000000000001', video_file_name: 'video.mp4', duration_seconds: 120,
    }).success).toBe(true);
  });
});
