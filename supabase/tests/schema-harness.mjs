import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const migrations = new URL('../migrations/', import.meta.url);

// Never read or execute historical production record imports, even in memory.
export const excludedMigrations = new Map([
  ['20260618165348_import_poetics_org_data.sql', 'Historical production organization/guest import'],
  ['20260618170310_add_beyond_expo_event_pods.sql', 'Historical production event/pod data repair'],
  ['20260618171820_restore_day2_beyond_expo.sql', 'Historical production guest restore/delete'],
]);

// New migration files require review before execution: an unknown file could
// be another production import. Keep this inventory explicit and fail closed.
const reviewedSchemaMigrations = new Set([
  '000001_core_schema.sql', '000002_rls_policies.sql', '000003_device_tables.sql',
  '000004_realtime_private_channel.sql', '000005_storage.sql', '000006_cron_sweeps.sql',
  '000007_dashboard_owned_ops.sql', '000008_dashboard_parity_tables.sql',
  '000009_pod_device_command_timestamps.sql', '000010_pod_device_command_requested_by_text.sql',
  '000011_timeslot_labels_text.sql', '000012_platform_owner_virtual_org_access.sql',
  '000013_email_infra_resend.sql', '000014_cron_vault.sql', '000015_vault_rpc.sql', '000016_fix_vault_rpc.sql',
  '20260618190000_create_avatars_bucket_policies.sql',
  '20260619070000_fix_pending_invitations_unique_index.sql',
  '20260620100000_enforce_lowercase_pending_invitations_email.sql',
  '20261013041627_atomic_booking_allocation.sql',
  '20261013043626_enforce_tenant_schema_boundaries.sql',
  '20261013044439_enforce_role_and_realtime_authority.sql',
  '20261013044529_secure_device_pairing.sql',
  '20261013044622_atomic_dashboard_scheduling.sql',
  '20261013045458_configured_vault_cron_wrappers.sql',
  '20261013054622_restore_settings_writes_and_operational_publication.sql',
]);

// Only unavailable extension installation is omitted. Application DDL, DML,
// functions, policies, triggers and grants are executed from the original files.
const extensionOmissions = new Map([
  ['000001_core_schema.sql', ['create extension if not exists pgcrypto;']],
  ['000008_dashboard_parity_tables.sql', ['create extension if not exists pgcrypto;']],
  ['000006_cron_sweeps.sql', ['create extension if not exists pg_cron;']],
  ['000013_email_infra_resend.sql', [
    'CREATE EXTENSION IF NOT EXISTS pg_net SCHEMA extensions;',
    "DO $$ BEGIN\n  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN\n    CREATE EXTENSION pg_cron;\n  END IF;\nEND $$;",
    'CREATE EXTENSION IF NOT EXISTS pgmq;',
  ]],
]);

const bootstrap = `
  create role anon nosuperuser nobypassrls;
  create role authenticated nosuperuser nobypassrls;
  create role service_role nosuperuser bypassrls;
  create schema auth;
  create schema storage;
  create schema realtime;
  create schema extensions;
  create schema cron;
  create schema net;
  create schema pgmq;
  create schema vault;
  create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb default '{}', last_sign_in_at timestamptz);
  create table auth.identities(user_id uuid references auth.users(id), provider text);
  create function auth.jwt() returns jsonb language sql stable as $$
    select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
  $$;
  create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
  create function auth.role() returns text language sql stable as $$ select auth.jwt()->>'role' $$;
  create table storage.buckets(id text primary key, name text, public boolean default false);
  create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text references storage.buckets(id), name text);
  alter table storage.objects enable row level security;
  create function storage.foldername(name text) returns text[] language sql immutable as $$
    select (string_to_array(name, '/'))[1:array_length(string_to_array(name, '/'), 1)-1]
  $$;
  create table realtime.messages(id bigint generated always as identity, topic text, payload jsonb, extension text not null default 'broadcast', event text);
  create function realtime.topic() returns text language sql stable as $$ select current_setting('realtime.topic', true) $$;
  create publication supabase_realtime;
  -- Scheduler stores definitions only: it cannot execute jobs or make requests.
  create table cron.job(jobid bigint generated always as identity primary key, jobname text unique, schedule text, command text);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
    insert into cron.job(jobname, schedule, command) values(job_name, schedule, command)
    on conflict(jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid
  $$;
  create function cron.unschedule(name text) returns boolean language sql as $$
    with removed as (delete from cron.job where jobname=name returning 1) select exists(select 1 from removed)
  $$;
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language plpgsql as $$
    begin raise exception 'Network execution forbidden in schema tests'; end
  $$;
  create function pgmq.create(queue_name text) returns void language plpgsql as $$ begin return; end $$;
  create function pgmq.send(queue_name text, payload jsonb) returns bigint language plpgsql as $$
    begin raise exception 'PGMQ runtime not implemented in schema tests'; end
  $$;
  create function pgmq.read(queue_name text, vt integer, batch_size integer)
    returns table(msg_id bigint, read_ct integer, message jsonb) language plpgsql as $$
    begin raise exception 'PGMQ runtime not implemented in schema tests'; end
  $$;
  create function pgmq.delete(queue_name text, message_id bigint) returns boolean language plpgsql as $$
    begin raise exception 'PGMQ runtime not implemented in schema tests'; end
  $$;
  create table vault.secrets(id uuid primary key default gen_random_uuid(), name text unique, secret text, description text);
  create view vault.decrypted_secrets as select id, name, secret as decrypted_secret from vault.secrets;
  create function vault.create_secret(secret text, name text, description text) returns uuid language sql as $$
    insert into vault.secrets(secret,name,description) values(secret,name,description) returning id
  $$;
  create function vault.update_secret(secret_id uuid, secret_value text) returns void language sql as $$
    update vault.secrets set secret=secret_value where id=secret_id
  $$;
  grant usage on schema public, auth, storage, realtime to anon, authenticated, service_role;
  grant select, insert, update, delete on storage.objects, realtime.messages to anon, authenticated, service_role;
  grant usage, select on all sequences in schema realtime to anon, authenticated, service_role;
`;

export async function createSchema({ legacyGrants = true, seed = true, beforeMigration } = {}) {
  const db = new PGlite();
  const applied = [];
  const omittedExtensions = [];
  try {
    await db.exec(bootstrap);
    if (legacyGrants) {
      // Model Supabase legacy defaults BEFORE migrations, so explicit revokes
      // (especially the new payment tables) remain intact and testable.
      await db.exec(`alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
        alter default privileges in schema public grant usage, select on sequences to anon, authenticated, service_role;`);
    }
    const files = (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort();
    for (const name of excludedMigrations.keys()) assert.ok(files.includes(name), `Stale exclusion: ${name}`);
    for (const name of files) {
      assert.ok(reviewedSchemaMigrations.has(name) || excludedMigrations.has(name),
        `Review migration before adding it to schema-harness.mjs: ${name}`);
    }
    for (const name of files) {
      if (excludedMigrations.has(name)) continue;
      await beforeMigration?.(db, name);
      let sql = await readFile(new URL(name, migrations), 'utf8');
      for (const omission of extensionOmissions.get(name) ?? []) {
        assert.equal(sql.split(omission).length, 2, `Extension omission must match exactly once: ${name}`);
        sql = sql.replace(omission, '-- Extension supplied by schema test bootstrap.');
        omittedExtensions.push({ migration: name, statement: omission });
      }
      try { await db.exec(sql); }
      catch (error) { throw new Error(`Migration ${name} failed: ${error.message}`, { cause: error }); }
      applied.push(name);
    }
    if (seed) await seedTenants(db);
    return { db, applied, omittedExtensions };
  } catch (error) {
    await db.close();
    throw error;
  }
}

export const id = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const orgA = id(1, 1);
export const orgB = id(1, 2);
export const identities = {
  ordinary: { user: id(9, 1), orgs: [] },
  operator: { user: id(9, 2), orgs: [orgA], role: 'station_manager' },
  admin: { user: id(9, 3), orgs: [orgA], role: 'admin' },
  superAdmin: { user: id(9, 4), orgs: [orgA], role: 'super_admin' },
  otherAdmin: { user: id(9, 5), orgs: [orgB], role: 'admin' },
  platformOwner: { user: id(9, 6), orgs: [orgA, orgB] },
};

export async function seedTenants(db) {
  for (const [name, identity] of Object.entries(identities)) {
    await db.query('insert into auth.users(id,email) values($1,$2)', [identity.user, `${name}@example.test`]);
    await db.query('insert into profiles(id,email,display_name) values($1,$2,$3)', [identity.user, `${name}@example.test`, `Synthetic ${name}`]);
  }
  await db.query('insert into platform_admins(user_id) values($1)', [identities.platformOwner.user]);
  for (const n of [1, 2]) {
    const org = id(1, n), pod = id(2, n), device = id(3, n), event = id(4, n), experience = id(5, n), reservation = id(6, n);
    await db.query('insert into organizations(id,name,slug) values($1,$2,$3)', [org, `Synthetic Tenant ${n}`, `synthetic-${n}`]);
    await db.query('insert into pods(id,organization_id,name) values($1,$2,$3)', [pod, org, `Pod ${n}`]);
    await db.query('insert into pod_devices(id,organization_id,pod_id) values($1,$2,$3)', [device, org, pod]);
    await db.query('insert into pod_device_telemetry(device_id,organization_id,pod_id) values($1,$2,$3)', [device, org, pod]);
    await db.query("insert into pod_device_commands(id,device_id,organization_id,command) values($1,$2,$3,'pause')", [id(7,n), device, org]);
    await db.query("insert into app_settings(organization_id,key,value) values($1,'test','synthetic')", [org]);
    await db.query("insert into setup_requests(organization_id,pod_id,guest_name,requested_by) values($1,$2,'Synthetic Guest','Synthetic Operator')", [org,pod]);
    await db.query("insert into experiences(id,organization_id,name) values($1,$2,'Synthetic Film')", [experience,org]);
    await db.query("insert into timeslot_events(id,organization_id,name,event_date,start_time,end_time,time_zone) values($1,$2,'Synthetic Event',current_date+7,'10:00','12:00','UTC')", [event,org]);
    await db.query('insert into event_experiences(organization_id,event_id,experience_id) values($1,$2,$3)', [org,event,experience]);
    await db.query('insert into event_pods(organization_id,event_id,pod_id) values($1,$2,$3)', [org,event,pod]);
    await db.query('insert into booking_tokens(organization_id,event_id,token) values($1,$2,$3)', [org,event,`synthetic-token-${n}`]);
    await db.query("insert into timeslot_reservations(id,organization_id,event_id,guest_name,film) values($1,$2,$3,'Synthetic Guest','Synthetic Film')", [reservation,org,event]);
    await db.query("insert into timeslot_assignments(organization_id,event_id,reservation_id,pod_id,timeslot,ticket_price) values($1,$2,$3,$4,'10:00-10:30',$5)", [org,event,reservation,pod,n*10]);
    await db.query("insert into timeslot_blocked_slots(organization_id,event_id,pod_id,timeslot) values($1,$2,$3,'11:30-12:00')", [org,event,pod]);
    await db.query("insert into customer_bookings(id,organization_id,event_id,experience_id,reservation_id,pod_id,booking_code,guest_name,guest_email,timeslot) values($1,$2,$3,$4,$5,$6,$7,'Synthetic Guest','guest@example.test','10:00-10:30')", [id(8,n),org,event,experience,reservation,pod,`SYNTHETIC-${n}`]);
    await db.query("insert into pending_invitations(organization_id,email,token) values($1,$2,$3)", [org,`invite${n}@example.test`,`synthetic-invite-${n}`]);
  }
  for (const identity of Object.values(identities)) {
    if (!identity.role) continue;
    await db.query('insert into organization_members(organization_id,user_id,role) values($1,$2,$3)', [identity.orgs[0],identity.user,identity.role]);
  }
}

// All role probes are rolled back, including successful writes in a failing
// regression. SET LOCAL prevents identity/role contamination of later tests.
export async function asRole(db, identity, run, { role = 'authenticated', claims = {} } = {}) {
  assert.ok(['authenticated', 'anon', 'service_role'].includes(role));
  await db.exec('begin');
  try {
    await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: identity?.user, role, ...claims })]);
    await db.exec(`set local role ${role}`);
    return await run(db);
  } finally {
    await db.exec('rollback');
  }
}

// Expected errors need a savepoint so subsequent assertions can inspect state.
export async function denied(db, sql, params = [], codes = ['42501']) {
  await db.exec('savepoint denial');
  let error;
  try { await db.query(sql, params); } catch (caught) { error = caught; }
  await db.exec('rollback to savepoint denial; release savepoint denial');
  assert.ok(error, `Expected denial, but statement succeeded: ${sql}`);
  assert.ok(codes.includes(error.code), `Expected ${codes.join('/')} but got ${error.code}: ${error.message}`);
}

export async function noRowsOrDenied(db, sql, params = []) {
  await db.exec('savepoint no_rows');
  let result, error;
  try { result = await db.query(sql, params); } catch (caught) { error = caught; }
  await db.exec('rollback to savepoint no_rows; release savepoint no_rows');
  if (error) assert.equal(error.code, '42501', error.message);
  else assert.deepEqual(result.rows, [], sql);
}
