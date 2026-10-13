import { z } from 'zod';

const uuid = z.string().uuid();
const isoTimestamp = z.string().datetime({ offset: true });

export const RealtimeSessionSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_at: z.number().int().nullable(),
  expires_in: z.number().int().nullable(),
  topic: z.string().min(1)
});

export const PairResponseSchema = z.object({
  device_id: uuid,
  organization_id: uuid,
  pod_id: uuid.nullable(),
  device_token: z.string().min(1),
  realtime: RealtimeSessionSchema.nullable()
});

export const DeviceCommandSchema = z.object({
  id: uuid,
  device_id: uuid,
  command: z.string().min(1),
  payload: z.record(z.string(), z.unknown()).default({}),
  requested_at: isoTimestamp.optional(),
  expires_at: isoTimestamp.optional(),
  status: z.enum(['queued', 'ack', 'failed', 'expired']).optional(),
  acked_at: isoTimestamp.nullable().optional(),
  error: z.string().nullable().optional(),
  received_at: isoTimestamp.nullable().optional(),
  started_at: isoTimestamp.nullable().optional(),
  failed_at: isoTimestamp.nullable().optional()
});

export const KioskConfigSchema = z.object({
  enabled: z.boolean(),
  source: z.enum(['timeslot', 'staged']).nullable().optional(),
  experience_id: uuid.nullable().optional(),
  experience_name: z.string().nullable().optional(),
  video_file_name: z.string().nullable().optional(),
  intro_video_file_names: z.array(z.string()).default([]),
  duration_seconds: z.number().int().nonnegative().nullable().optional(),
  subtitles: z
    .object({
      enabled: z.boolean().default(false),
      language: z.string().nullable().optional()
    })
    .nullable()
    .optional()
}).superRefine((config, context) => {
  if (!config.enabled) return;
  if (!config.experience_id) context.addIssue({ code: z.ZodIssueCode.custom, path: ['experience_id'], message: 'Enabled kiosk requires an experience ID.' });
  if (!config.video_file_name?.trim()) context.addIssue({ code: z.ZodIssueCode.custom, path: ['video_file_name'], message: 'Enabled kiosk requires a playable filename.' });
});

export const HeartbeatRequestSchema = z.object({
  battery_percent: z.number().int().min(0).max(100).nullable().optional(),
  is_charging: z.boolean().nullable().optional(),
  temperature_celsius: z.number().min(-50).max(150).nullable().optional(),
  playback_state: z.enum(['idle', 'loading', 'playing', 'paused', 'finished', 'error']),
  playback_position_seconds: z.number().int().min(0).nullable().optional(),
  playback_duration_seconds: z.number().int().min(0).nullable().optional(),
  current_app_id: uuid.nullable().optional(),
  current_experience_id: uuid.nullable().optional(),
  subtitle_tracks: z.array(z.string()).default([]),
  boot_id: z.string().nullable().optional(),
  telemetry_seq: z.number().int().nonnegative().nullable().optional(),
  device_monotonic_ms: z.number().int().nonnegative().nullable().optional(),
  playback_position_ms: z.number().int().nonnegative().nullable().optional(),
  playback_duration_ms: z.number().int().nonnegative().nullable().optional()
});

export const HeartbeatResponseSchema = z.object({
  ok: z.boolean(),
  telemetry_persisted: z.boolean().optional(),
  telemetry_error: z.enum(['experience_lookup_failed', 'telemetry_write_failed', 'device_write_failed']).nullable().optional(),
  pod_id: uuid.nullable().optional(),
  pending_commands: z.array(DeviceCommandSchema).default([]),
  kiosk: KioskConfigSchema.nullable().optional(),
  realtime_topic: z.string().nullable().optional(),
  realtime_enabled: z.boolean().optional()
});

export const AckRequestSchema = z.object({
  command_id: uuid,
  status: z.enum(['ack', 'failed']).optional(),
  result: z.enum(['ack', 'failed']).optional(),
  error: z.string().nullable().optional()
}).refine((value) => value.status || value.result, {
  message: 'Either status or result is required.'
});

export const TelemetryPayloadSchema = z.object({
  device_id: uuid,
  pod_id: uuid.nullable().optional(),
  playback_state: z.enum(['idle', 'loading', 'playing', 'paused', 'finished', 'error']),
  playback_position_seconds: z.number().int().min(0).nullable().optional(),
  playback_duration_seconds: z.number().int().min(0).nullable().optional(),
  current_experience_id: uuid.nullable().optional(),
  battery_percent: z.number().int().min(0).max(100).nullable().optional(),
  is_charging: z.boolean().nullable().optional(),
  temperature_celsius: z.number().min(-50).max(150).nullable().optional(),
  subtitle_tracks: z.array(z.string()).default([]),
  heartbeat_at: isoTimestamp.nullable().optional(),
  boot_id: z.string().nullable().optional(),
  telemetry_seq: z.number().int().nonnegative().nullable().optional(),
  device_monotonic_ms: z.number().int().nonnegative().nullable().optional(),
  playback_position_ms: z.number().int().nonnegative().nullable().optional(),
  playback_duration_ms: z.number().int().nonnegative().nullable().optional(),
  received_at: isoTimestamp.nullable().optional()
});

export const PresenceStateSchema = z.object({
  device_id: uuid,
  pod_id: uuid.nullable().optional(),
  playback_state: z.enum(['idle', 'loading', 'playing', 'paused', 'finished', 'error']),
  battery_percent: z.number().int().min(0).max(100).nullable().optional(),
  updated_at: isoTimestamp.nullable().optional(),
  boot_id: z.string().nullable().optional(),
  telemetry_seq: z.number().int().nonnegative().nullable().optional()
});

export type RealtimeSession = z.infer<typeof RealtimeSessionSchema>;
export type PairResponse = z.infer<typeof PairResponseSchema>;
export type HeartbeatRequest = z.infer<typeof HeartbeatRequestSchema>;
export type HeartbeatResponse = z.infer<typeof HeartbeatResponseSchema>;
export type DeviceCommand = z.infer<typeof DeviceCommandSchema>;
export type AckRequest = z.infer<typeof AckRequestSchema>;
export type TelemetryPayload = z.infer<typeof TelemetryPayloadSchema>;
export type PresenceState = z.infer<typeof PresenceStateSchema>;
export type KioskConfig = z.infer<typeof KioskConfigSchema>;
