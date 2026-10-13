import { readPendingCommands, type CommandDatabase } from './pending-commands.ts';

type Row = Record<string, unknown>;
const NOW = '2026-10-13T10:00:00.000Z';
function assert(value: unknown, message = 'Assertion failed'): asserts value {
  if (!value) throw new Error(message);
}

function fixture(ignoreFilters = false) {
  const rows: Row[] = [
    { id: 'foreign-org-command', device_id: 'device-B', organization_id: 'org-A', status: 'queued', expires_at: null, requested_at: '2026-10-13T09:59:30Z' },
    { id: 'valid-command', device_id: 'device-B', organization_id: 'org-B', status: 'queued', expires_at: '2026-10-13T10:00:20Z', requested_at: '2026-10-13T09:59:40Z' },
    { id: 'wrong-device', device_id: 'device-A', organization_id: 'org-B', status: 'queued', expires_at: null },
    { id: 'expired', device_id: 'device-B', organization_id: 'org-B', status: 'queued', expires_at: NOW },
    { id: 'acked', device_id: 'device-B', organization_id: 'org-B', status: 'ack', expires_at: null },
  ];
  const filters: [string, unknown][] = [];
  let expiry = '', ordering = '', limit = 0;
  const db = {
    from(table: string) {
      assert(table === 'pod_device_commands');
      const query = {
        select(columns: string) { assert(columns.includes('organization_id')); return query; },
        eq(column: string, value: unknown) { filters.push([column, value]); return query; },
        or(value: string) { expiry = value; return query; },
        order(column: string, options: { ascending: boolean }) { assert(options.ascending); ordering = column; return query; },
        limit(value: number) { limit = value; return query; },
        then(resolve: (result: { data: Row[]; error: null }) => unknown) {
          return Promise.resolve({ data: ignoreFilters ? rows : rows.filter(row => filters.every(([key, value]) => row[key] === value)), error: null }).then(resolve);
        },
      };
      return query;
    },
  } as CommandDatabase;
  return { db, filters, get expiry() { return expiry; }, get ordering() { return ordering; }, get limit() { return limit; } };
}

Deno.test('heartbeat does not deliver historical org-A commands targeting an org-B device', async () => {
  const f = fixture();
  const commands = await readPendingCommands(f.db, 'device-B', 'org-B', NOW);
  assert(commands.length === 1 && commands[0].id === 'valid-command');
  assert(f.filters.some(([column, value]) => column === 'device_id' && value === 'device-B'));
  assert(f.filters.some(([column, value]) => column === 'organization_id' && value === 'org-B'));
  assert(f.filters.some(([column, value]) => column === 'status' && value === 'queued'));
  assert(f.expiry === `expires_at.is.null,expires_at.gt.${NOW}`);
  assert(f.ordering === 'requested_at' && f.limit === 10);
});

Deno.test('defensive delivery validation rejects foreign, expired, acknowledged, and wrong-device rows', async () => {
  const f = fixture(true);
  const commands = await readPendingCommands(f.db, 'device-B', 'org-B', NOW);
  assert(commands.length === 1 && commands[0].id === 'valid-command');
});

Deno.test('missing authenticated command scope never queries the database', async () => {
  const f = fixture();
  assert((await readPendingCommands(f.db, 'device-B', '', NOW)).length === 0);
  assert(f.filters.length === 0);
});
