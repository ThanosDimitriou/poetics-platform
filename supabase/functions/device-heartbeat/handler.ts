import { errorResponse, jsonResponse, optionsResponse } from '../_shared/cors.ts';
import { validateHeartbeat } from './validation.ts';
import type { KioskConfig } from './kiosk.ts';

export type HeartbeatRow = Record<string, unknown>;
export interface HeartbeatDevice {
  id: string;
  organization_id: string;
  pod_id: string | null;
  auth_user_id?: string | null;
  realtime_topic?: string | null;
  realtime_enabled?: boolean | null;
}
export interface PersistenceError { code?: string }
export interface HeartbeatRepository {
  experienceExists(experienceId: string, organizationId: string): Promise<boolean>;
  saveTelemetry(row: HeartbeatRow): Promise<PersistenceError | null>;
  saveDevice(device: HeartbeatDevice, patch: HeartbeatRow): Promise<PersistenceError | null>;
  pendingCommands(device: HeartbeatDevice, now: string): Promise<HeartbeatRow[]>;
}
type TelemetryError = 'experience_lookup_failed' | 'telemetry_write_failed' | 'device_write_failed';
type PersistenceResult = { telemetry_persisted: boolean; telemetry_error: TelemetryError | null };

async function persistTelemetry(repository: HeartbeatRepository, device: HeartbeatDevice, body: HeartbeatRow, now: string): Promise<PersistenceResult> {
  let experienceId = typeof body.current_experience_id === 'string' ? body.current_experience_id.toLowerCase() : null;
  if (experienceId) {
    try {
      if (!await repository.experienceExists(experienceId, device.organization_id)) experienceId = null;
    } catch {
      return { telemetry_persisted: false, telemetry_error: 'experience_lookup_failed' };
    }
  }
  const telemetry: HeartbeatRow = {
    device_id: device.id, organization_id: device.organization_id, pod_id: device.pod_id,
    battery_percent: body.battery_percent ?? null, is_charging: body.is_charging ?? null,
    temperature_celsius: body.temperature_celsius ?? null, playback_state: body.playback_state ?? 'idle',
    current_experience_id: experienceId,
    playback_position_seconds: body.playback_position_seconds ?? 0,
    playback_duration_seconds: body.playback_duration_seconds ?? 0,
    playback_position_ms: body.playback_position_ms ?? null, playback_duration_ms: body.playback_duration_ms ?? null,
    subtitle_tracks: Array.isArray(body.subtitle_tracks) ? body.subtitle_tracks : [],
    boot_id: body.boot_id ?? null, telemetry_seq: body.telemetry_seq ?? null,
    device_monotonic_ms: body.device_monotonic_ms ?? null, heartbeat_at: now, received_at: now,
  };
  let failure: TelemetryError | null = null;
  try {
    let error = await repository.saveTelemetry(telemetry);
    // An experience can disappear after the authorized lookup. Retry exactly
    // once with only that optional reference cleared; retain all FK constraints.
    if (error?.code === '23503' && telemetry.current_experience_id !== null) {
      telemetry.current_experience_id = null;
      error = await repository.saveTelemetry(telemetry);
    }
    if (error) failure = 'telemetry_write_failed';
  } catch { failure = 'telemetry_write_failed'; }

  const patch: HeartbeatRow = {
    last_seen_at: now, status: body.is_charging ? 'charging' : 'online',
    playback_state: telemetry.playback_state, current_experience_id: telemetry.current_experience_id,
    playback_position_ms: telemetry.playback_position_ms, playback_duration_ms: telemetry.playback_duration_ms,
    playback_position_seconds: telemetry.playback_position_seconds, playback_duration_seconds: telemetry.playback_duration_seconds,
    battery_percent: telemetry.battery_percent, is_charging: telemetry.is_charging,
    temperature_celsius: telemetry.temperature_celsius, boot_id: telemetry.boot_id,
    telemetry_seq: telemetry.telemetry_seq, device_monotonic_ms: telemetry.device_monotonic_ms,
    realtime_topic: `pods:${device.organization_id}`, realtime_enabled: Boolean(device.auth_user_id), updated_at: now,
  };
  // Attempt device freshness even if the separate telemetry row could not save.
  try {
    let error = await repository.saveDevice(device, patch);
    if (error?.code === '23503' && patch.current_experience_id !== null) {
      patch.current_experience_id = null;
      error = await repository.saveDevice(device, patch);
    }
    if (error) failure ??= 'device_write_failed';
  } catch { failure ??= 'device_write_failed'; }
  return { telemetry_persisted: failure === null, telemetry_error: failure };
}

export function createHeartbeatHandler(dependencies: {
  authenticate(request: Request): Promise<HeartbeatDevice | null>;
  repository: HeartbeatRepository;
  kiosk(device: HeartbeatDevice, now: Date): Promise<KioskConfig>;
  now?: () => Date;
}) {
  return async (request: Request): Promise<Response> => {
    if (request.method === 'OPTIONS') return optionsResponse();
    if (request.method !== 'POST') return errorResponse('Method not allowed', 405);
    try {
      const device = await dependencies.authenticate(request);
      if (!device?.id || !device.organization_id) return errorResponse('Unauthorized', 401);
      const body: unknown = await request.json().catch(() => null);
      const validationError = validateHeartbeat(body);
      if (validationError) return errorResponse(validationError, 400);
      const now = (dependencies.now?.() ?? new Date()).toISOString();

      // Command polling starts independently and remains authoritative. Its
      // failure rejects this request; only telemetry persistence is degraded.
      const [pendingCommands, persistence, kiosk] = await Promise.all([
        dependencies.repository.pendingCommands(device, now),
        persistTelemetry(dependencies.repository, device, body as HeartbeatRow, now),
        dependencies.kiosk(device, new Date(now)),
      ]);
      return jsonResponse({
        ok: true, pod_id: device.pod_id ?? null, pending_commands: pendingCommands, kiosk,
        ...persistence,
        realtime_topic: device.realtime_topic ?? `pods:${device.organization_id}`,
        realtime_enabled: Boolean(device.realtime_enabled || device.auth_user_id),
      });
    } catch {
      // No raw DB exceptions, device IDs, or tenant UUIDs in logs/responses.
      return errorResponse('Unable to process heartbeat; retry', 503);
    }
  };
}
