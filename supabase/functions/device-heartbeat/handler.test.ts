import { createHeartbeatHandler, type HeartbeatDevice, type HeartbeatRepository, type HeartbeatRow, type PersistenceError } from './handler.ts';
import { createHeartbeatRepository, type HeartbeatDatabase } from './repository.ts';

const DEVICE: HeartbeatDevice = { id: 'device-A', organization_id: 'org-A', pod_id: 'pod-A', auth_user_id: 'paired-user' };
const EXPERIENCE = '11111111-1111-4111-8111-111111111111';
const NOW = '2026-10-13T10:00:00.000Z';
const STOP = { id: 'stop-command', command: 'stop', device_id: DEVICE.id, organization_id: DEVICE.organization_id, status: 'queued', expires_at: null, payload: {} };
function assert(value: unknown, message = 'Assertion failed'): asserts value { if (!value) throw new Error(message); }

function fixture(options: {
  device?: HeartbeatDevice | null;
  exists?: boolean;
  lookupThrows?: boolean;
  commandThrows?: boolean;
  telemetryThrows?: boolean;
  deviceThrows?: boolean;
  telemetryErrors?: (PersistenceError | null)[];
  deviceErrors?: (PersistenceError | null)[];
} = {}) {
  const telemetryWrites: HeartbeatRow[] = [], deviceWrites: HeartbeatRow[] = [], lookups: string[][] = [];
  let commandReads = 0;
  const repository: HeartbeatRepository = {
    experienceExists: (id, org) => {
      lookups.push([id,org]);
      return options.lookupThrows ? Promise.reject(new Error('Sensitive database detail')) : Promise.resolve(options.exists !== false);
    },
    saveTelemetry: (row) => {
      telemetryWrites.push(structuredClone(row));
      return options.telemetryThrows ? Promise.reject(new Error('Sensitive telemetry detail')) : Promise.resolve(options.telemetryErrors?.[telemetryWrites.length-1] ?? null);
    },
    saveDevice: (device, patch) => {
      assert(device.id === DEVICE.id && device.organization_id === DEVICE.organization_id);
      deviceWrites.push(structuredClone(patch));
      return options.deviceThrows ? Promise.reject(new Error('Sensitive device detail')) : Promise.resolve(options.deviceErrors?.[deviceWrites.length-1] ?? null);
    },
    pendingCommands: (device, now) => {
      commandReads++;
      assert(device.id === DEVICE.id && device.organization_id === DEVICE.organization_id && now === NOW);
      return options.commandThrows ? Promise.reject(new Error('Sensitive command detail')) : Promise.resolve([STOP]);
    },
  };
  const handler = createHeartbeatHandler({
    authenticate: () => Promise.resolve('device' in options ? options.device! : DEVICE),
    repository, kiosk: () => Promise.resolve({enabled:false}), now: () => new Date(NOW),
  });
  return {
    telemetryWrites,deviceWrites,lookups,get commandReads() { return commandReads; },
    request: (body: unknown = {playback_state:'playing',current_experience_id:EXPERIENCE}) => handler(new Request('http://localhost/heartbeat',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
    })),
  };
}

Deno.test('stale/foreign experience is cleared while paired-device STOP remains deliverable',async () => {
  const f = fixture({exists:false});
  const response = await f.request({playback_state:'playing',current_experience_id:EXPERIENCE,organization_id:'forged-org',device_id:'forged-device'});
  assert(response.status === 200);
  const result = await response.json();
  assert(result.telemetry_persisted === true && result.telemetry_error === null);
  assert(result.pending_commands[0].id === STOP.id);
  assert(f.lookups[0][0] === EXPERIENCE && f.lookups[0][1] === DEVICE.organization_id);
  assert(f.telemetryWrites[0].current_experience_id === null && f.deviceWrites[0].current_experience_id === null);
  assert(f.telemetryWrites[0].organization_id === DEVICE.organization_id && f.telemetryWrites[0].device_id === DEVICE.id);
});

Deno.test('same-tenant experience is retained and valid telemetry fields remain intact',async () => {
  const f = fixture();
  const result = await (await f.request({playback_state:'paused',current_experience_id:EXPERIENCE,battery_percent:42,is_charging:true,telemetry_seq:9,subtitle_tracks:['en']})).json();
  assert(result.telemetry_persisted && result.pending_commands[0].command === 'stop');
  assert(f.telemetryWrites[0].current_experience_id === EXPERIENCE && f.deviceWrites[0].current_experience_id === EXPERIENCE);
  assert(f.telemetryWrites[0].battery_percent === 42 && f.telemetryWrites[0].telemetry_seq === 9);
  assert(f.deviceWrites[0].status === 'charging' && f.deviceWrites[0].last_seen_at === NOW);
});

Deno.test('valid uppercase UUID references are normalized before scoped lookup',async () => {
  const f = fixture();
  const uppercase = 'ABCDEFAB-ABCD-4ABC-8ABC-ABCDEFABCDEF';
  const response = await f.request({current_experience_id:uppercase});
  assert(response.status === 200);
  assert(f.lookups[0][0] === uppercase.toLowerCase());
  assert(f.telemetryWrites[0].current_experience_id === uppercase.toLowerCase());
});

Deno.test('experience deletion after lookup retries telemetry once with NULL',async () => {
  const f = fixture({telemetryErrors:[{code:'23503'},null]});
  const result = await (await f.request()).json();
  assert(result.telemetry_persisted && result.pending_commands[0].id === STOP.id);
  assert(f.telemetryWrites.length === 2 && f.telemetryWrites[0].current_experience_id === EXPERIENCE && f.telemetryWrites[1].current_experience_id === null);
  assert(f.deviceWrites[0].current_experience_id === null);
});

Deno.test('experience deletion between telemetry and device writes retries device once with NULL',async () => {
  const f = fixture({deviceErrors:[{code:'23503'},null]});
  const result = await (await f.request()).json();
  assert(result.telemetry_persisted && result.pending_commands.length === 1);
  assert(f.deviceWrites.length === 2 && f.deviceWrites[0].current_experience_id === EXPERIENCE && f.deviceWrites[1].current_experience_id === null);
});

Deno.test('persistent telemetry/FK failure is explicitly degraded and still drains commands',async () => {
  for (const telemetryErrors of [[{code:'23503'},{code:'23503'}],[{code:'XX000'}]]) {
    const f = fixture({telemetryErrors});
    const response = await f.request();
    const result = await response.json();
    assert(response.status === 200 && result.ok && !result.telemetry_persisted);
    assert(result.telemetry_error === 'telemetry_write_failed' && result.pending_commands[0].id === STOP.id);
    assert(f.telemetryWrites.length === telemetryErrors.length && f.deviceWrites.length === 1);
  }
});

Deno.test('telemetry/device transport errors and lookup errors are sanitized and do not suppress STOP',async () => {
  for (const [options,expected] of [
    [{telemetryThrows:true},'telemetry_write_failed'],[{deviceThrows:true},'device_write_failed'],
    [{lookupThrows:true},'experience_lookup_failed'],
  ] as const) {
    const f = fixture(options);
    const response = await f.request();
    const raw = await response.text();
    const result = JSON.parse(raw);
    assert(response.status === 200 && result.telemetry_persisted === false && result.telemetry_error === expected);
    assert(result.pending_commands[0].id === STOP.id && !raw.includes('Sensitive'));
  }
});

Deno.test('command lookup failure is retriable, never success with an empty queue',async () => {
  const f = fixture({commandThrows:true,telemetryErrors:[{code:'XX000'}]});
  const response = await f.request();
  const result = await response.json();
  assert(response.status === 503 && !result.ok && !('pending_commands' in result));
});

Deno.test('existing heartbeat validation and authentication still gate all reads/writes',async () => {
  for (const body of [null,[],{playback_state:'bogus'},{current_experience_id:'not-uuid'},{battery_percent:101},{telemetry_seq:-1}]) {
    const f = fixture();
    assert((await f.request(body)).status === 400);
    assert(f.telemetryWrites.length === 0 && f.commandReads === 0 && f.lookups.length === 0);
  }
  const f = fixture({device:null});
  assert((await f.request()).status === 401 && f.commandReads === 0);
});

function queryDatabase(data: unknown, error: PersistenceError | null = null) {
  const filters: [string,unknown][] = [];
  const query = {
    select: (_columns: string) => query,
    eq: (column: string,value: unknown) => { filters.push([column,value]); return query; },
    or: (_filters: string) => query,
    order: (_column: string,_options: {ascending:boolean}) => query,
    limit: (_count: number) => query,
    maybeSingle: () => Promise.resolve({data,error}),
    then: (resolve: (value: {data:unknown;error:PersistenceError|null}) => unknown) => Promise.resolve({data,error}).then(resolve),
  };
  return { filters,database:{from:(_table:string) => ({select:query.select,update:(_row:HeartbeatRow) => query,upsert:(_row:HeartbeatRow) => query})} as HeartbeatDatabase };
}

Deno.test('repository experience lookup requires authenticated organization even for matching IDs',async () => {
  const f = queryDatabase({id:EXPERIENCE,organization_id:'foreign-org'});
  assert(!await createHeartbeatRepository(f.database).experienceExists(EXPERIENCE,DEVICE.organization_id));
  assert(f.filters.some(([k,v]) => k === 'organization_id' && v === DEVICE.organization_id));
  assert(f.filters.some(([k,v]) => k === 'id' && v === EXPERIENCE));
});

Deno.test('repository command errors/malformed results fail instead of becoming empty success',async () => {
  for (const f of [queryDatabase(null,{code:'XX000'}),queryDatabase(null),queryDatabase({})]) {
    let rejected = false;
    try { await createHeartbeatRepository(f.database).pendingCommands(DEVICE,NOW); } catch { rejected = true; }
    assert(rejected);
  }
});

Deno.test('repository retains command device/org filters and rejects historical foreign records',async () => {
  const f = queryDatabase([STOP,{...STOP,id:'foreign',organization_id:'foreign-org'},{...STOP,id:'expired',expires_at:NOW}]);
  const commands = await createHeartbeatRepository(f.database).pendingCommands(DEVICE,NOW);
  assert(commands.length === 1 && commands[0].id === STOP.id);
  assert(f.filters.some(([k,v]) => k === 'organization_id' && v === DEVICE.organization_id));
  assert(f.filters.some(([k,v]) => k === 'device_id' && v === DEVICE.id));
});
