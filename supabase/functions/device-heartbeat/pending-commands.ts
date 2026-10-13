type Row = Record<string, unknown>;
type Result = { data: unknown; error: { message: string } | null };
interface CommandQuery extends PromiseLike<Result> {
  eq(column: string, value: unknown): CommandQuery;
  or(filters: string): CommandQuery;
  order(column: string, options: { ascending: boolean }): CommandQuery;
  limit(count: number): CommandQuery;
}
export interface CommandDatabase {
  from(table: string): { select(columns: string): CommandQuery };
}

/** Service-role reads must reject historical cross-tenant command/device links. */
export async function readPendingCommands(
  database: CommandDatabase,
  deviceId: string,
  organizationId: string,
  now: string,
): Promise<Row[]> {
  if (!deviceId || !organizationId || !Number.isFinite(Date.parse(now))) return [];
  const { data, error } = await database.from('pod_device_commands')
    .select('id, device_id, organization_id, command, payload, requested_at, expires_at, status, acked_at, error, received_at, started_at, failed_at')
    .eq('device_id', deviceId)
    .eq('organization_id', organizationId)
    .eq('status', 'queued')
    .or(`expires_at.is.null,expires_at.gt.${now}`)
    .order('requested_at', { ascending: true })
    .limit(10);
  if (error || !Array.isArray(data)) return [];
  return (data as Row[]).filter(command => command.device_id === deviceId
    && command.organization_id === organizationId && command.status === 'queued'
    && (command.expires_at == null || (typeof command.expires_at === 'string' && Date.parse(command.expires_at) > Date.parse(now))));
}
