import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { asRole, createSchema, denied, identities, noRowsOrDenied, orgA, orgB } from './schema-harness.mjs';

let db, fresh;
const migration = new URL('../migrations/20261013054622_restore_settings_writes_and_operational_publication.sql',import.meta.url);
const operationalTables = ['pods','pod_devices','pod_device_telemetry','pod_device_commands','setup_requests'];
const parityTables = ['experiences','timeslot_events','event_experiences','event_pods','booking_tokens',
  'timeslot_reservations','timeslot_assignments','timeslot_blocked_slots','customer_bookings','pending_invitations','access_requests'];
const settingValues = [
  ['floor_width','8','12'],
  ['floor_width_m','8','12'], // Actual useFloorDimensions key.
  ['intro_videos_enabled','false','true'],
  ['consent_sections',JSON.stringify([{title:'Initial',body:'Synthetic initial consent'}]),
    JSON.stringify([{title:'Updated',body:'Synthetic consent with Unicode: Δ'}])],
];
const upsert = `insert into app_settings(organization_id,key,value) values($1,$2,$3)
  on conflict(organization_id,key) do update set value=excluded.value
  returning organization_id,key,value,id`;

before(async () => {
  ({db} = await createSchema());
  ({db:fresh} = await createSchema({legacyGrants:false}));
});
after(async () => { await db?.close(); await fresh?.close(); });

for (const [mode,connection] of [['legacy grants',() => db],['fresh grants',() => fresh]]) {
  for (const name of ['admin','superAdmin','platformOwner']) {
    test(`C2 ${mode}: ${name} inserts, upserts, reads and deletes floor/intro/consent settings`,async () => {
      const sql = connection();
      await asRole(sql,identities[name],async () => {
        const tenants = name === 'platformOwner' ? [orgA,orgB] : [orgA];
        for (const tenant of tenants) {
          for (const [key,initial,replacement] of settingValues) {
            const inserted = (await sql.query(upsert,[tenant,key,initial])).rows[0];
            assert.equal(inserted.organization_id,tenant);
            assert.equal(inserted.value,initial);
            const updated = (await sql.query(upsert,[tenant,key,replacement])).rows[0];
            assert.equal(updated.id,inserted.id,'ON CONFLICT must update the same row');
            assert.equal(updated.value,replacement);
            const stored = (await sql.query('select value from app_settings where organization_id=$1 and key=$2',[tenant,key])).rows[0].value;
            if (key === 'consent_sections') assert.deepEqual(JSON.parse(stored),JSON.parse(replacement));
            else assert.equal(stored,replacement);
            // Actual UI uses SELECT id followed by UPDATE id, rather than a DB
            // upsert. Prove that separate branch too, with RETURNING evidence.
            assert.equal((await sql.query('update app_settings set value=$1,updated_at=now() where id=$2 returning value',[initial,inserted.id])).rows[0].value,initial);
            assert.equal((await sql.query('delete from app_settings where id=$1 returning id',[inserted.id])).rows.length,1);
          }
        }
        if (name === 'platformOwner') assert.deepEqual((await sql.query('select * from organization_members where user_id=auth.uid()')).rows,[]);
      });
    });
  }

  test(`C2 ${mode}: station operator reads own settings but cannot insert, upsert, update or delete`,async () => {
    const sql = connection();
    await asRole(sql,identities.operator,async () => {
      assert.deepEqual((await sql.query('select organization_id,key,value from app_settings')).rows,[{organization_id:orgA,key:'test',value:'synthetic'}]);
      await denied(sql,upsert,[orgA,'floor_width_m','20']);
      await denied(sql,upsert,[orgA,'test','overwritten']);
      assert.deepEqual((await sql.query("update app_settings set value='Forbidden' where organization_id=$1 returning *",[orgA])).rows,[]);
      assert.deepEqual((await sql.query('delete from app_settings where organization_id=$1 returning *',[orgA])).rows,[]);
      assert.equal((await sql.query("select value from app_settings where organization_id=$1 and key='test'",[orgA])).rows[0].value,'synthetic');
    });
  });

  test(`C2 ${mode}: tenant admins cannot write, upsert or reassign settings into the other tenant`,async () => {
    const sql = connection();
    for (const [name,own,foreign] of [['admin',orgA,orgB],['otherAdmin',orgB,orgA]]) {
      await asRole(sql,identities[name],async () => {
        await denied(sql,upsert,[foreign,'floor_width_m','99']);
        await denied(sql,upsert,[foreign,'test','foreign overwrite']);
        // A distinct key avoids a uniqueness violation masking WITH CHECK.
        await sql.query(upsert,[own,'moving_setting','own']);
        await denied(sql,"update app_settings set organization_id=$1 where organization_id=$2 and key='moving_setting'",[foreign,own]);
        assert.deepEqual((await sql.query("update app_settings set value='Forbidden' where organization_id=$1 returning *",[foreign])).rows,[]);
        assert.deepEqual((await sql.query('delete from app_settings where organization_id=$1 returning *',[foreign])).rows,[]);
        await sql.exec('reset role');
        assert.equal((await sql.query("select value from app_settings where organization_id=$1 and key='test'",[foreign])).rows[0].value,'synthetic');
      });
    }
  });
}

test('C2 ordinary authenticated and anonymous callers cannot read or mutate tenant settings',async () => {
  for (const [identity,role] of [[identities.ordinary,'authenticated'],[null,'anon']]) {
    await asRole(db,identity,async () => {
      await noRowsOrDenied(db,'select * from app_settings');
      await denied(db,upsert,[orgA,'intro_videos_enabled','true']);
      await noRowsOrDenied(db,"update app_settings set value='Forbidden' returning *");
      await noRowsOrDenied(db,'delete from app_settings returning *');
    },{role});
  }
});

test('C2 service role retains explicit settings CRUD on a fresh schema',async () => {
  await asRole(fresh,null,async () => {
    for (const tenant of [orgA,orgB]) {
      await fresh.query(upsert,[tenant,'floor_width_m','10']);
      assert.equal((await fresh.query(upsert,[tenant,'floor_width_m','15'])).rows[0].value,'15');
      assert.equal((await fresh.query("delete from app_settings where organization_id=$1 and key='floor_width_m' returning *",[tenant])).rows.length,1);
    }
  },{role:'service_role'});
});

test('C5 publication includes all five operational tables and the eleven existing parity tables',async () => {
  const result = await db.query("select schemaname,tablename from pg_publication_tables where pubname='supabase_realtime' order by tablename");
  assert.deepEqual(result.rows,[...operationalTables,...parityTables].sort().map((tablename) => ({schemaname:'public',tablename})));
});

test('C5 migration replay is idempotent with a partially configured operational publication',async () => {
  // Roll back the entire replay: synthetic settings and other tests remain intact.
  await db.exec('begin');
  try {
    await db.exec('alter publication supabase_realtime drop table public.pods, public.setup_requests');
    const before = (await db.query("select * from app_settings order by organization_id,key")).rows;
    const source = await readFile(migration,'utf8');
    await db.exec(source);
    await db.exec(source);
    assert.equal((await db.query("select count(*)::integer as n from pg_publication_tables where pubname='supabase_realtime'")).rows[0].n,16);
    assert.deepEqual((await db.query('select * from app_settings order by organization_id,key')).rows,before);
  } finally { await db.exec('rollback'); }
});
