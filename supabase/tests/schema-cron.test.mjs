import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { asRole, createSchema, denied, identities } from './schema-harness.mjs';

let db;
const testKey = 'synthetic-cron-service-key-not-a-real-credential';
const wrappers = ['trigger_process_email_queue','trigger_device_presence_sweep'];
// Test-local replacement only: schema-harness.mjs retains its default stub that
// rejects every network request. This function records SQL values, never HTTP.
const recordingStub = `create or replace function net.http_post(url text, headers jsonb, body jsonb)
  returns bigint language plpgsql as $$ declare request_id bigint; begin
    insert into public.cron_test_http_calls(destination,request_headers,request_body)
      values(url,headers,body) returning id into request_id;
    return request_id;
  end; $$;`;

before(async () => {
  ({db} = await createSchema({seed:false}));
  await db.exec(`create table public.cron_test_http_calls(id bigint generated always as identity primary key,
      destination text,request_headers jsonb,request_body jsonb);
    revoke all on public.cron_test_http_calls from public,anon,authenticated,service_role;
    ${recordingStub}`);
});
after(async () => { await db?.close(); });

async function configure(url, key) {
  await db.query("delete from vault.secrets where name in ('cron_supabase_url','cron_service_role_key')");
  for (const [name,value] of [['cron_supabase_url',url],['cron_service_role_key',key]]) {
    if (value !== undefined) await db.query('select vault.create_secret($1,$2,$3)',[value,name,'Synthetic cron test configuration']);
  }
  await db.exec('truncate public.cron_test_http_calls');
}
async function invokeBoth() {
  for (const name of wrappers) await db.query(`select public.${name}()`);
}
async function calls() {
  return (await db.query('select destination,request_headers,request_body from public.cron_test_http_calls order by id')).rows;
}

test('unconfigured Vault and legacy app.settings produce zero HTTP calls',async () => {
  await configure(undefined,undefined);
  await db.query("select set_config('app.settings.supabase_url','https://legacy.example.test',false)");
  await db.query("select set_config('app.settings.service_role_key','legacy-synthetic-key',false)");
  await invokeBoth();
  assert.deepEqual(await calls(),[]);
  // An existing email key alone must never select an implicit project URL.
  await configure(undefined,testKey);
  await invokeBoth();
  assert.deepEqual(await calls(),[]);
});

test('missing, NULL, empty and PLACEHOLDER URL/key fail closed with zero requests',async () => {
  for (const [url,key] of [
    ['https://staging.example.test',undefined],
    [null,testKey],['https://staging.example.test',null],
    ['',testKey],['https://staging.example.test',''],
    ['   ',testKey],['https://staging.example.test','   '],
    ['PLACEHOLDER',testKey],['https://staging.example.test','PLACEHOLDER'],
    ['https://placeholder.example.test',testKey],['https://staging.example.test',' placeholder '],
  ]) {
    await configure(url,key);
    await invokeBoth();
    assert.equal((await calls()).length,0);
  }
});

test('malformed/unsafe origins and header injection never queue requests',async () => {
  for (const url of [
    'http://staging.example.test','https://user:password@staging.example.test',
    'https://staging.example.test/functions/v1','https://staging.example.test?destination=elsewhere',
    'https://staging.example.test#fragment','https://staging.example.test:65536',
    'https://staging.example.test:0','https://staging.example.test\nInjected: value',
    'file:///etc/passwd','https://',
  ]) {
    await configure(url,testKey);
    await invokeBoth();
    assert.equal((await calls()).length,0,url);
  }
  await configure('https://staging.example.test','key\r\nInjected: value');
  await invokeBoth();
  assert.deepEqual(await calls(),[]);
});

test('explicit loopback/staging configuration selects only that origin and rotates at runtime',async () => {
  for (const origin of ['http://127.0.0.1:54321','http://localhost:54321','http://[::1]:54321','https://staging.example.test']) {
    await configure(` ${origin}/ `,testKey);
    await invokeBoth();
    const recorded = await calls();
    assert.deepEqual(recorded.map((r) => r.destination),[
      `${origin}/functions/v1/process-email-queue`,`${origin}/functions/v1/device-presence-sweep`,
    ]);
    for (const request of recorded) {
      assert.deepEqual(request.request_headers,{'Content-Type':'application/json',Authorization:`Bearer ${testKey}`});
      assert.deepEqual(request.request_body,{});
    }
  }
  await configure('https://second-staging.example.test','rotated-synthetic-key');
  await invokeBoth();
  assert.ok((await calls()).every((r) => r.destination.startsWith('https://second-staging.example.test/')));
  assert.ok((await calls()).every((r) => r.request_headers.Authorization === 'Bearer rotated-synthetic-key'));
});

test('anon, authenticated/platform owner and service_role cannot execute wrappers or helper',async () => {
  await configure('https://staging.example.test',testKey);
  for (const role of ['anon','authenticated','service_role']) {
    await asRole(db,identities.platformOwner,async () => {
      for (const name of wrappers) await denied(db,`select public.${name}()`);
      await denied(db,"select public.cron_post_edge_function('process-email-queue')");
    },{role});
  }
  assert.deepEqual(await calls(),[]);
});

test('wrappers retain owner-only EXECUTE, SECURITY DEFINER, and fixed pg_catalog path',async () => {
  for (const signature of ['trigger_process_email_queue()','trigger_device_presence_sweep()','cron_post_edge_function(text)']) {
    const {rows:[metadata]} = await db.query(`select pg_get_userbyid(proowner)=current_user as owner_matches,
      has_function_privilege(current_user,oid,'EXECUTE') as owner_exec,prosecdef,proconfig,
      pg_get_functiondef(oid) as definition from pg_proc where oid=$1::regprocedure`,[`public.${signature}`]);
    assert.equal(metadata.owner_matches,true);
    assert.equal(metadata.owner_exec,true);
    assert.equal(metadata.prosecdef,true);
    assert.ok(metadata.proconfig.includes('search_path=pg_catalog'));
    assert.ok(!metadata.definition.includes('app.settings'));
    assert.ok(!metadata.definition.includes('.supabase.co'));
  }
});

test('scheduled definitions call the right owner wrappers with preserved cadence and no credentials',async () => {
  await configure('http://127.0.0.1:54321',testKey);
  const {rows:jobs} = await db.query("select jobname,schedule,command from cron.job where jobname in ('process-email-queue','device_presence_sweep') order by jobname");
  assert.equal(jobs.length,2);
  const expected = {
    device_presence_sweep: ['*/1 * * * *','select public.trigger_device_presence_sweep();'],
    'process-email-queue': ['5 seconds','select public.trigger_process_email_queue();'],
  };
  for (const job of jobs) {
    assert.deepEqual([job.schedule,job.command.trim()],expected[job.jobname]);
    // Execute only against the test-local recording function, never pg_net.
    await db.exec(job.command);
  }
  assert.equal((await calls()).length,2);
});

test('arbitrary endpoint names fail closed, and downstream errors cannot leak URL or key',async () => {
  await configure('https://private-staging.example.test',testKey);
  await assert.rejects(db.query("select public.cron_post_edge_function('../another-endpoint')"),(error) => error.code === '55000');
  assert.deepEqual(await calls(),[]);
  await db.exec(`create or replace function net.http_post(url text,headers jsonb,body jsonb) returns bigint language plpgsql as $$
    begin raise exception 'Simulated HTTP failure: url=% headers=%',url,headers; end; $$;`);
  try {
    for (const name of wrappers) {
      await assert.rejects(db.query(`select public.${name}()`),(error) => {
        assert.equal(error.code,'55000');
        assert.equal(error.message,'Scheduled Edge request could not be queued');
        const visible = [error.message,error.detail,error.hint,error.where].join(' ');
        assert.ok(!visible.includes(testKey));
        assert.ok(!visible.includes('private-staging.example.test'));
        return true;
      });
    }
  } finally { await db.exec(recordingStub); }
});
