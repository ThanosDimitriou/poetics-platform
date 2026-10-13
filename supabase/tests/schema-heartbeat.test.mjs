import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { before, after, test } from 'node:test';
import { createSchema, id, orgA, orgB } from './schema-harness.mjs';
import { createHeartbeatHandler } from '../functions/device-heartbeat/handler.ts';
import { createAckHandler } from '../functions/device-ack-command/handler.ts';

let db;
const deviceId = id(3,1);
const token = 'synthetic-paired-device-token';
const tokenHash = createHash('sha256').update(token).digest('hex');
const pairedUser = id(9,99);
before(async () => {
  ({db} = await createSchema());
  await db.query("insert into auth.users(id,email) values($1,'heartbeat-device@example.test')",[pairedUser]);
  await db.query('update pod_devices set device_token_hash=$1,auth_user_id=$2,paired_at=now() where id=$3',[tokenHash,pairedUser,deviceId]);
  await db.query('delete from pod_device_commands where device_id=$1',[deviceId]);
  await db.exec('set role service_role');
});
after(async () => { await db?.close(); });

async function authenticate(request) {
  const bearer = request.headers.get('authorization') || '';
  if (!bearer.startsWith('Bearer ')) return null;
  const hash = createHash('sha256').update(bearer.slice(7).trim()).digest('hex');
  const {rows} = await db.query('select id,organization_id,pod_id,auth_user_id,realtime_topic,realtime_enabled from pod_devices where device_token_hash=$1',[hash]);
  return rows[0] ?? null;
}
function request(body) {
  return new Request('http://localhost/device-heartbeat',{
    method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body),
  });
}
async function queueStop() {
  const {rows:[row]} = await db.query(`insert into pod_device_commands(device_id,organization_id,command,payload,expires_at)
    values($1,$2,'stop','{}',now()+interval '5 minutes') returning id`,[deviceId,orgA]);
  return row.id;
}
async function experience(organization = orgA) {
  const {rows:[row]} = await db.query("insert into experiences(organization_id,name) values($1,'Ephemeral playing film') returning id",[organization]);
  return row.id;
}
function columns(row) {
  const names = Object.keys(row);
  assert.ok(names.every((name) => /^[a-z_]+$/.test(name)));
  return names;
}

function repository({deleteAfterLookup=false,deleteAfterTelemetry=false} = {}) {
  const errors = [];
  let telemetryAttempts = 0, deviceAttempts = 0;
  const repo = {
    async experienceExists(experienceId,organizationId) {
      const {rows} = await db.query('select id from experiences where id=$1 and organization_id=$2',[experienceId,organizationId]);
      if (rows.length && deleteAfterLookup) await db.query('delete from experiences where id=$1 and organization_id=$2',[experienceId,organizationId]);
      return rows.length === 1;
    },
    async saveTelemetry(row) {
      telemetryAttempts++;
      const names = columns(row);
      try {
        await db.query(`insert into pod_device_telemetry(${names.join(',')}) values(${names.map((_,i) => `$${i+1}`).join(',')})
          on conflict(device_id) do update set ${names.filter((n) => n !== 'device_id').map((n) => `${n}=excluded.${n}`).join(',')}`,Object.values(row));
        if (deleteAfterTelemetry && row.current_experience_id) await db.query('delete from experiences where id=$1 and organization_id=$2',[row.current_experience_id,row.organization_id]);
        return null;
      } catch (error) { errors.push(error.code); return {code:error.code}; }
    },
    async saveDevice(device,patch) {
      deviceAttempts++;
      const names = columns(patch);
      try {
        const {rows} = await db.query(`update pod_devices set ${names.map((n,i) => `${n}=$${i+1}`).join(',')}
          where id=$${names.length+1} and organization_id=$${names.length+2} returning id`,[...Object.values(patch),device.id,device.organization_id]);
        return rows.length ? null : {code:'DEVICE_NOT_FOUND'};
      } catch (error) { errors.push(error.code); return {code:error.code}; }
    },
    async pendingCommands(device,now) {
      return (await db.query(`select * from pod_device_commands where device_id=$1 and organization_id=$2
        and status='queued' and (expires_at is null or expires_at>$3::timestamptz) order by requested_at limit 10`,[device.id,device.organization_id,now])).rows;
    },
  };
  return {repo,errors,get telemetryAttempts() {return telemetryAttempts;},get deviceAttempts() {return deviceAttempts;}};
}

async function heartbeat(repo,experienceId) {
  const handler = createHeartbeatHandler({authenticate,repository:repo,kiosk:async () => ({enabled:false})});
  const response = await handler(request({playback_state:'playing',current_experience_id:experienceId,battery_percent:73,telemetry_seq:17,subtitle_tracks:['en']}));
  return {response,result:await response.json()};
}
async function acknowledge(stopId) {
  const handler = createAckHandler(authenticate,{
    find:async (commandId,device) => (await db.query('select id,status from pod_device_commands where id=$1 and device_id=$2 and organization_id=$3',[commandId,device.id,device.organization_id])).rows[0] ?? null,
    complete:async (commandId,device,status,patch) => (await db.query(`update pod_device_commands set status=$1,acked_at=$2,failed_at=$3,error=$4
      where id=$5 and device_id=$6 and organization_id=$7 and status=$8 returning id`,[patch.status,patch.acked_at,patch.failed_at,patch.error,commandId,device.id,device.organization_id,status])).rows.length === 1,
  });
  assert.equal((await handler(request({command_id:stopId,status:'ack'}))).status,200);
}

test('paired headset stale experience reproduces FK 23503, then heartbeat delivers and acknowledges STOP',async () => {
  const deleted = await experience();
  await db.query('update pod_devices set current_experience_id=$1 where id=$2',[deleted,deviceId]);
  await db.query('delete from experiences where id=$1',[deleted]);
  // Reproduce the original heartbeat failure on the actual composite FK.
  await assert.rejects(db.query(`insert into pod_device_telemetry(device_id,organization_id,pod_id,current_experience_id)
    values($1,$2,$3,$4) on conflict(device_id) do update set current_experience_id=excluded.current_experience_id`,[deviceId,orgA,id(2,1),deleted]),(error) => error.code === '23503');
  const stopId = await queueStop();
  const f = repository();
  const {response,result} = await heartbeat(f.repo,deleted);
  assert.equal(response.status,200);
  assert.equal(result.telemetry_persisted,true);
  assert.equal(result.telemetry_error,null);
  assert.ok(result.pending_commands.some((c) => c.id === stopId && c.command === 'stop'));
  assert.equal((await db.query('select current_experience_id from pod_device_telemetry where device_id=$1',[deviceId])).rows[0].current_experience_id,null);
  assert.equal((await db.query('select current_experience_id from pod_devices where id=$1',[deviceId])).rows[0].current_experience_id,null);
  await acknowledge(stopId);
  assert.ok(!(await heartbeat(f.repo,deleted)).result.pending_commands.some((c) => c.id === stopId));
  assert.equal((await db.query('select status from pod_device_commands where id=$1',[stopId])).rows[0].status,'ack');
});

test('foreign experience never persists across tenant boundaries and STOP still drains',async () => {
  const foreign = await experience(orgB);
  const stopId = await queueStop();
  const {response,result} = await heartbeat(repository().repo,foreign);
  assert.equal(response.status,200);
  assert.equal(result.telemetry_persisted,true);
  assert.ok(result.pending_commands.some((c) => c.id === stopId));
  const {rows:[row]} = await db.query('select organization_id,current_experience_id from pod_device_telemetry where device_id=$1',[deviceId]);
  assert.equal(row.organization_id,orgA);
  assert.equal(row.current_experience_id,null);
  await acknowledge(stopId);
});

test('real deletion between scoped lookup and telemetry upsert triggers one FK retry with NULL',async () => {
  const film = await experience();
  const stopId = await queueStop();
  const f = repository({deleteAfterLookup:true});
  const {response,result} = await heartbeat(f.repo,film);
  assert.equal(response.status,200);
  assert.equal(result.telemetry_persisted,true);
  assert.deepEqual(f.errors,['23503']);
  assert.equal(f.telemetryAttempts,2);
  assert.ok(result.pending_commands.some((c) => c.id === stopId));
  await acknowledge(stopId);
});

test('real deletion between telemetry upsert and device update triggers one device FK retry',async () => {
  const film = await experience();
  const stopId = await queueStop();
  const f = repository({deleteAfterTelemetry:true});
  const {response,result} = await heartbeat(f.repo,film);
  assert.equal(response.status,200);
  assert.equal(result.telemetry_persisted,true);
  assert.deepEqual(f.errors,['23503']);
  assert.equal(f.deviceAttempts,2);
  assert.ok(result.pending_commands.some((c) => c.id === stopId));
  await acknowledge(stopId);
});

test('persistent SQL telemetry failure is explicit while STOP delivery/ack remains functional',async () => {
  const stopId = await queueStop();
  await db.exec(`reset role; create function public.test_heartbeat_write_failure() returns trigger language plpgsql as $$
    begin raise exception 'Synthetic telemetry failure' using errcode='XX000'; end; $$;
    create trigger test_heartbeat_write_failure before insert or update on pod_device_telemetry
      for each row execute function public.test_heartbeat_write_failure(); set role service_role;`);
  try {
    const f = repository();
    const {response,result} = await heartbeat(f.repo,null);
    assert.equal(response.status,200);
    assert.equal(result.telemetry_persisted,false);
    assert.equal(result.telemetry_error,'telemetry_write_failed');
    assert.ok(result.pending_commands.some((c) => c.id === stopId));
    assert.deepEqual(f.errors,['XX000']);
    await acknowledge(stopId);
    assert.ok(!(await heartbeat(f.repo,null)).result.pending_commands.some((c) => c.id === stopId));
  } finally {
    await db.exec('reset role; drop trigger test_heartbeat_write_failure on pod_device_telemetry; drop function public.test_heartbeat_write_failure(); set role service_role;');
  }
});
