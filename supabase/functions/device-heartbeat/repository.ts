import type { HeartbeatDevice, HeartbeatRepository, HeartbeatRow, PersistenceError } from './handler.ts';

type Result = { data: unknown; error: (PersistenceError & { message?: string }) | null };
interface Query extends PromiseLike<Result> {
  select(columns: string): Query;
  eq(column: string, value: unknown): Query;
  or(filters: string): Query;
  order(column: string, options: { ascending: boolean }): Query;
  limit(count: number): Query;
  maybeSingle(): PromiseLike<Result>;
}
export interface HeartbeatDatabase {
  from(table: string): {
    select(columns: string): Query;
    upsert(values: HeartbeatRow): Query;
    update(values: HeartbeatRow): Query;
  };
}

export function createHeartbeatRepository(database: HeartbeatDatabase): HeartbeatRepository {
  return {
    async experienceExists(experienceId: string, organizationId: string) {
      const { data, error } = await database.from('experiences').select('id, organization_id')
        .eq('id', experienceId).eq('organization_id', organizationId).maybeSingle();
      if (error) throw new Error('Experience lookup unavailable');
      const row = data as HeartbeatRow | null;
      return row?.id === experienceId && row.organization_id === organizationId;
    },
    async saveTelemetry(row: HeartbeatRow) {
      const { error } = await database.from('pod_device_telemetry').upsert(row);
      return error;
    },
    async saveDevice(device: HeartbeatDevice, patch: HeartbeatRow) {
      const { data, error } = await database.from('pod_devices').update(patch)
        .eq('id', device.id).eq('organization_id', device.organization_id).select('id').maybeSingle();
      return error ?? (data ? null : { code: 'DEVICE_NOT_FOUND' });
    },
    async pendingCommands(device: HeartbeatDevice, now: string) {
      if (!device.id || !device.organization_id || !Number.isFinite(Date.parse(now))) throw new Error('Missing authenticated command scope');
      const { data, error } = await database.from('pod_device_commands')
        .select('id, device_id, organization_id, command, payload, requested_at, expires_at, status, acked_at, error, received_at, started_at, failed_at')
        .eq('device_id', device.id).eq('organization_id', device.organization_id).eq('status', 'queued')
        .or(`expires_at.is.null,expires_at.gt.${now}`).order('requested_at', { ascending: true }).limit(10);
      if (error || !Array.isArray(data)) throw new Error('Command lookup unavailable');
      return (data as HeartbeatRow[]).filter(command => command.device_id === device.id
        && command.organization_id === device.organization_id && command.status === 'queued'
        && (command.expires_at == null || (typeof command.expires_at === 'string' && Date.parse(command.expires_at) > Date.parse(now))));
    },
  };
}
