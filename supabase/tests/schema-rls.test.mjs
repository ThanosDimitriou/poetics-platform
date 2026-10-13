import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { asRole, createSchema, denied, excludedMigrations, id, identities, noRowsOrDenied, orgA, orgB, seedTenants } from './schema-harness.mjs';

let db, applied, omittedExtensions;
before(async () => { ({ db, applied, omittedExtensions } = await createSchema()); });
after(async () => { await db?.close(); });

const tenantTables = [
  'organizations', 'organization_members', 'pods', 'pod_devices', 'pod_device_telemetry',
  'pod_device_commands', 'app_settings', 'setup_requests', 'experiences', 'timeslot_events',
  'event_experiences', 'event_pods', 'booking_tokens', 'timeslot_reservations',
  'timeslot_assignments', 'timeslot_blocked_slots', 'customer_bookings', 'pending_invitations',
];
const rpcCalls = [
  ['booking_slot_instant(null::timestamp,null::text)', 'booking_slot_instant(timestamp,text)'],
  ['booking_event_slot_times(null::uuid,null::uuid)', 'booking_event_slot_times(uuid,uuid)'],
  ["allocate_customer_booking('{}'::jsonb)", 'allocate_customer_booking(jsonb)'],
  ['booking_result(null::uuid)', 'booking_result(uuid)'],
  ['bind_booking_checkout(null::uuid,null::text)', 'bind_booking_checkout(uuid,text)'],
  ['finalize_booking_payment(null::uuid,null::text,null::bigint,null::text)', 'finalize_booking_payment(uuid,text,bigint,text)'],
  ['expire_booking_checkout(null::uuid,null::text)', 'expire_booking_checkout(uuid,text)'],
];

test('migration chain applies every non-import migration with only six explicit extension omissions', () => {
  assert.ok(applied.length >= 21);
  assert.equal(omittedExtensions.length, 6);
  assert.ok(applied.includes('20261013041627_atomic_booking_allocation.sql'));
  assert.ok(applied.includes('20261013043626_enforce_tenant_schema_boundaries.sql'));
  for (const name of excludedMigrations.keys()) assert.ok(!applied.includes(name));
});

test('real schema evolution preserves text slot labels, requested_by and booking triggers', async () => {
  const columns = await db.query(`select table_name,column_name,data_type from information_schema.columns
    where table_schema='public' and ((table_name in ('timeslot_assignments','timeslot_blocked_slots','customer_bookings') and column_name='timeslot')
    or (table_name='pod_device_commands' and column_name='requested_by'))`);
  assert.equal(columns.rows.length, 4);
  assert.ok(columns.rows.every((r) => r.data_type === 'text'));
  const triggers = await db.query("select tgname from pg_trigger where tgname in ('guard_assignment_capacity','guard_block_capacity')");
  assert.equal(triggers.rows.length, 2);
  const publication = await db.query("select tablename from pg_publication_tables where pubname='supabase_realtime'");
  assert.equal(publication.rows.length, 16);
});

for (const [name, identity] of Object.entries(identities)) {
  test(`${name}: reads only authorized tenants across all 18 dashboard/report tables`, async () => {
    await asRole(db, identity, async () => {
      assert.equal((await db.query('select current_user as name')).rows[0].name, 'authenticated');
      for (const table of tenantTables) {
        const column = table === 'organizations' ? 'id' : 'organization_id';
        const actual = (await db.query(`select distinct ${column} as org from public.${table} order by org`)).rows.map((r) => r.org);
        assert.deepEqual(actual, identity.orgs, table);
      }
    });
  });

  test(`${name}: report joins/counts/revenue cannot aggregate another tenant`, async () => {
    await asRole(db, identity, async () => {
      const rows = (await db.query(`select e.organization_id as org, count(distinct b.id)::integer as bookings,
        sum(a.ticket_price)::integer as revenue from timeslot_events e
        join timeslot_reservations r on r.event_id=e.id
        join timeslot_assignments a on a.reservation_id=r.id
        join customer_bookings b on b.reservation_id=r.id group by e.organization_id order by org`)).rows;
      assert.deepEqual(rows, identity.orgs.map((org) => ({ org, bookings: 1, revenue: org === orgA ? 10 : 20 })));
    });
  });
}

test('platform owner has virtual super_admin for both tenants and no visible membership row', async () => {
  await asRole(db, identities.platformOwner, async () => {
    assert.deepEqual((await db.query('select org_role(auth.uid(),$1) as a,org_role(auth.uid(),$2) as b', [orgA,orgB])).rows, [{ a:'super_admin',b:'super_admin' }]);
    assert.deepEqual((await db.query('select * from organization_members where user_id=auth.uid()')).rows, []);
    assert.equal((await db.query("insert into pods(organization_id,name) values($1,'Owner B') returning id", [orgB])).rows.length, 1);
  });
});

for (const name of ['ordinary', 'operator', 'admin', 'superAdmin', 'otherAdmin']) {
  test(`${name}: foreign tenant updates/deletes are filtered and target rows remain intact`, async () => {
    const foreign = name === 'otherAdmin' ? orgA : orgB;
    await asRole(db, identities[name], async () => {
      for (const [table, column] of [['pods','name'],['pod_devices','status'],['timeslot_events','name'],['customer_bookings','guest_name']]) {
        const beforeRow = await db.query(`select * from ${table} where organization_id=$1`, [identities[name].orgs[0] ?? orgA]);
        await noRowsOrDenied(db,`update ${table} set ${column}='Forbidden' where organization_id=$1 returning *`, [foreign]);
        assert.deepEqual((await db.query(`delete from ${table} where organization_id=$1 returning *`, [foreign])).rows, [], table);
        assert.deepEqual((await db.query(`select * from ${table} where organization_id=$1`, [identities[name].orgs[0] ?? orgA])).rows, beforeRow.rows);
      }
      // Inspect the actual target with migration-owner privileges inside the
      // rollback-only transaction, rather than inferring safety from zero rows.
      await db.exec('reset role');
      assert.equal((await db.query('select name from pods where organization_id=$1',[foreign])).rows[0].name, `Pod ${foreign === orgA ? 1 : 2}`);
      assert.equal((await db.query('select status from pod_devices where organization_id=$1',[foreign])).rows[0].status, 'offline');
      assert.equal((await db.query('select guest_name from customer_bookings where organization_id=$1',[foreign])).rows[0].guest_name, 'Synthetic Guest');
      assert.equal((await db.query('select name from timeslot_events where organization_id=$1',[foreign])).rows[0].name, 'Synthetic Event');
    });
  });
}

for (const name of ['operator', 'admin', 'superAdmin']) {
  test(`${name}: device/pod/command write role gates and organization_id reassignment`, async () => {
    await asRole(db, identities[name], async () => {
      for (const table of ['pods','pod_devices']) {
        // Secure pairing owns device identity/status fields. Clients retain only
        // pod_id reassignment; test its real UPDATE grant and RLS role gate.
        const change = table === 'pods' ? "name='Allowed'" : 'pod_id=pod_id';
        const updated = await db.query(`update ${table} set ${change} where organization_id=$1 returning *`, [orgA]);
        assert.equal(updated.rows.length, name === 'operator' ? 0 : 1, table);
        if (name !== 'operator') await denied(db, `update ${table} set organization_id=$1 where organization_id=$2`, [orgB,orgA]);
      }
      const command = "insert into pod_device_commands(organization_id,device_id,command) values($1,$2,'pause') returning id";
      if (name === 'operator') await denied(db,command,[orgA,id(3,1)]);
      else assert.equal((await db.query(command,[orgA,id(3,1)])).rows.length,1);
      await denied(db,command,[orgB,id(3,2)]);
      await denied(db,"insert into pods(organization_id,name) values($1,'Forbidden')",[orgB]);
      await denied(db,'insert into pod_devices(organization_id) values($1)',[orgB]);
    });
  });
}

test('station operator retains setup/event access while reservation writes require admins', async () => {
  await asRole(db, identities.operator, async () => {
    for (const [table,column] of [['timeslot_events','name'],['timeslot_reservations','guest_name'],['customer_bookings','guest_name'],['setup_requests','guest_name']]) {
      assert.equal((await db.query(`update ${table} set ${column}='Updated' where organization_id=$1 returning *`,[orgA])).rows.length,table === 'timeslot_reservations' ? 0 : 1,table);
      if (table === 'timeslot_reservations') await noRowsOrDenied(db,`update ${table} set organization_id=$1 where organization_id=$2 returning *`,[orgB,orgA]);
      else await denied(db,`update ${table} set organization_id=$1 where organization_id=$2`,[orgB,orgA]);
    }
    await denied(db,"insert into timeslot_events(organization_id,name,event_date,start_time,end_time) values($1,'Forbidden','2026-10-13','10:00','12:00')",[orgB]);
    await denied(db,"insert into customer_bookings(organization_id,event_id,experience_id,booking_code,guest_name,guest_email,timeslot) values($1,$2,$3,'FORBIDDEN','Synthetic','synthetic@example.test','10:30-11:00')",[orgB,id(4,2),id(5,2)]);
  });
});

test('assignment capacity trigger allows own slot and rejects cross-tenant pod/reservation', async () => {
  await asRole(db, identities.admin, async () => {
    const sql = "insert into timeslot_assignments(organization_id,event_id,reservation_id,pod_id,timeslot) values($1,$2,$3,$4,'10:30-11:00') returning id";
    assert.equal((await db.query(sql,[orgA,id(4,1),id(6,1),id(2,1)])).rows.length,1);
    await denied(db,sql,[orgA,id(4,1),id(6,1),id(2,2)],['23514']);
    await denied(db,sql,[orgA,id(4,1),id(6,2),id(2,1)],['23514']);
    await denied(db,sql,[orgA,id(4,1),id(6,1),id(2,1)],['23505']);
  });
});

test('anon cannot read or mutate operational tables or report inputs', async () => {
  await asRole(db,null,async () => {
    for (const table of tenantTables.filter((table) => table !== 'booking_tokens')) {
      await noRowsOrDenied(db,`select * from ${table}`);
      await noRowsOrDenied(db,`delete from ${table} returning *`);
    }
    await denied(db,"insert into pods(organization_id,name) values($1,'Forbidden')",[orgA]);
    await denied(db,"insert into pod_device_commands(organization_id,device_id,command) values($1,$2,'pause')",[orgA,id(3,1)]);
    await noRowsOrDenied(db,"update customer_bookings set status='checked_in' returning *");
  },{role:'anon'});
});

for (const [name, identity, role] of [['anon',null,'anon'],['ordinary',identities.ordinary,'authenticated'],['admin',identities.admin,'authenticated'],['platformOwner',identities.platformOwner,'authenticated']]) {
  test(`${name}: all seven new booking RPCs and both private tables remain service-only`, async () => {
    await asRole(db,identity,async () => {
      for (const [call] of rpcCalls) await denied(db,`select public.${call}`);
      for (const table of ['booking_payment_intents','booking_request_keys']) await denied(db,`select * from ${table}`);
    },{role});
  });
}

test('service_role retains explicit booking RPC grants and real booking works on the full schema', async () => {
  await asRole(db,null,async () => {
    for (const [,signature] of rpcCalls) {
      assert.equal((await db.query("select has_function_privilege(current_user,$1,'EXECUTE') as allowed",[`public.${signature}`])).rows[0].allowed,true);
    }
    const result = (await db.query('select allocate_customer_booking($1::jsonb) as result',[JSON.stringify({ token:'synthetic-token-1',experience_id:id(5,1),guest_name:'Synthetic Booking',guest_email:'booking@example.test',timeslot:'10:30-11:00' })])).rows[0].result;
    assert.equal(result.booking.organization_id,orgA);
    assert.equal(result.booking.status,'confirmed');
    assert.equal((await db.query('select count(*)::integer as n from customer_bookings')).rows[0].n,3);
  },{role:'service_role'});
});

test('private channel SQL policies admit own org and deny foreign org/user_metadata spoofing', async () => {
  await db.exec("insert into realtime.messages(topic,payload) values('synthetic','{}')");
  await asRole(db,identities.operator,async () => {
    await db.query("select set_config('realtime.topic',$1,true)",[`pods:${orgA}`]);
    assert.equal((await db.query('select * from realtime.messages')).rows.length,1);
    await db.query("insert into realtime.messages(topic,payload,extension) values($1,'{}','presence')",[`pods:${orgA}`]);
    await db.query("select set_config('realtime.topic',$1,true)",[`pods:${orgB}`]);
    assert.deepEqual((await db.query('select * from realtime.messages')).rows,[]);
    await denied(db,"insert into realtime.messages(topic,payload) values($1,'{}')",[`pods:${orgB}`]);
  },{claims:{user_metadata:{organization_id:orgB}}});
});

test('invitation lowercasing and uniqueness survive the full migration chain', async () => {
  await asRole(db,identities.admin,async () => {
    await denied(db,'insert into pending_invitations(organization_id,email) values($1,$2)',[orgA,'Mixed@Example.test'],['23514']);
    await denied(db,'insert into pending_invitations(organization_id,email) values($1,$2)',[orgA,'invite1@example.test'],['23505']);
  });
});

// Readiness regressions below assert intended security, not the vulnerable
// behavior. A failure is a release finding; none are skipped or marked TODO.
test('SECURITY: every application table has RLS enabled', async () => {
  const unprotected = await db.query("select tablename from pg_tables where schemaname='public' and not rowsecurity order by tablename");
  assert.deepEqual(unprotected.rows,[]);
});

test('SECURITY: anonymous users cannot read profiles', async () => {
  await asRole(db,null,async () => {
    await noRowsOrDenied(db,'select id,email from profiles');
  },{role:'anon'});
});

test('SECURITY: tenant admin cannot modify a foreign user profile', async () => {
  await asRole(db,identities.admin,async () => {
    assert.deepEqual((await db.query("update profiles set display_name='Forbidden' where id=$1 returning id",[identities.otherAdmin.user])).rows,[]);
  });
});

test('SECURITY: anonymous users cannot enumerate active booking bearer tokens', async () => {
  await asRole(db,null,async () => {
    await noRowsOrDenied(db,'select token,organization_id from booking_tokens');
  },{role:'anon'});
});

for (const [label, sql, params] of [
  ['command targets a foreign device', "insert into pod_device_commands(organization_id,device_id,command) values($1,$2,'pause')",[orgA,id(3,2)]],
  ['device links a foreign pod', 'insert into pod_devices(organization_id,pod_id) values($1,$2)',[orgA,id(2,2)]],
  ['event links a foreign pod', 'insert into event_pods(organization_id,event_id,pod_id) values($1,$2,$3)',[orgA,id(4,1),id(2,2)]],
  ['event links a foreign experience', 'insert into event_experiences(organization_id,event_id,experience_id) values($1,$2,$3)',[orgA,id(4,1),id(5,2)]],
  ['reservation links a foreign event', "insert into timeslot_reservations(organization_id,event_id,guest_name,film) values($1,$2,'Synthetic','Synthetic')",[orgA,id(4,2)]],
  ['setup request targets a foreign pod', "insert into setup_requests(organization_id,pod_id,guest_name,requested_by) values($1,$2,'Synthetic','Synthetic')",[orgA,id(2,2)]],
  ['booking links a foreign event and experience', "insert into customer_bookings(organization_id,event_id,experience_id,booking_code,guest_name,guest_email,timeslot) values($1,$2,$3,'CROSS-TENANT','Synthetic','synthetic@example.test','10:30-11:00')",[orgA,id(4,2),id(5,2)]],
]) {
  test(`SECURITY: reject forged relationship when ${label}`, async () => {
    await asRole(db,identities.admin,async () => { await denied(db,sql,params,['42501','23514','23503']); });
  });
}

test('SECURITY: anonymous callers cannot execute the privileged email-queue trigger', async () => {
  assert.equal((await db.query("select has_function_privilege('anon','public.trigger_process_email_queue()','EXECUTE') as allowed")).rows[0].allowed,false);
});

test('COMPATIBILITY: clean deployment supplies explicit dashboard and service table grants without legacy defaults', async () => {
  const fresh = await createSchema({legacyGrants:false});
  try {
    const missing = [];
    for (const role of ['authenticated','service_role']) {
      for (const table of tenantTables) {
        const allowed = (await fresh.db.query("select has_table_privilege($1,$2,'SELECT') as allowed",[role,`public.${table}`])).rows[0].allowed;
        if (!allowed) missing.push(`${role}:${table}`);
      }
    }
    assert.deepEqual(missing,[]);
    await asRole(fresh.db,identities.admin,async () => {
      assert.equal((await fresh.db.query('select * from pods')).rows.length,1);
      assert.equal((await fresh.db.query("insert into pods(organization_id,name) values($1,'Fresh grant') returning id",[orgA])).rows.length,1);
      await denied(fresh.db,"insert into pods(organization_id,name) values($1,'Foreign')",[orgB]);
      await denied(fresh.db,'select * from booking_payment_intents');
    });
    await asRole(fresh.db,null,async () => {
      const request = {token:'synthetic-token-1',experience_id:id(5,1),guest_name:'Fresh Booking',guest_email:'fresh@example.test',timeslot:'10:30-11:00'};
      assert.equal((await fresh.db.query('select allocate_customer_booking($1::jsonb) as result',[JSON.stringify(request)])).rows[0].result.booking.organization_id,orgA);
    },{role:'service_role'});
    await asRole(fresh.db,null,async () => {
      await denied(fresh.db,'select * from booking_tokens');
      await denied(fresh.db,'select * from profiles');
      await fresh.db.query("insert into access_requests(email,full_name) values('access@example.test','Synthetic Request')");
      await denied(fresh.db,'select * from access_requests');
    },{role:'anon'});
  } finally { await fresh.db.close(); }
});

for (const [name,identity] of Object.entries(identities)) {
  test(`${name}: self-profile editing and tenant-team display retain the intended visibility`,async () => {
    await asRole(db,identity,async () => {
      const expected = Object.values(identities).filter((subject) =>
        subject.user === identity.user || name === 'platformOwner'
        || (subject.role && subject.orgs.some((org) => identity.orgs.includes(org)))
      ).map((subject) => subject.user).sort();
      assert.deepEqual((await db.query('select id from profiles order by id')).rows.map((row) => row.id),expected);
      assert.deepEqual((await db.query("update profiles set display_name='Self edit',avatar_url='synthetic.png' where id=auth.uid() returning id")).rows,[{id:identity.user}]);
      assert.deepEqual((await db.query("update profiles set display_name='Other edit' where id<>auth.uid() returning id")).rows,[]);
      await denied(db,"insert into profiles(id,email) values($1,'forged@example.test')",[id(9,100)]);
    });
  });
}

const referenceUpdates = [
  ['pod_device_commands','device_id',3],
  ['pod_devices','pod_id',2],
  ['event_pods','pod_id',2],
  ['event_experiences','experience_id',5],
  ['timeslot_reservations','event_id',4],
  ['setup_requests','pod_id',2],
  ['customer_bookings','event_id',4],
  ['customer_bookings','experience_id',5],
  ['customer_bookings','reservation_id',6],
  ['customer_bookings','pod_id',2],
  ['booking_tokens','event_id',4],
  ['pod_device_telemetry','device_id',3],
  ['pod_device_telemetry','pod_id',2],
];

for (const [name,identity,role] of [
  ['anon',null,'anon'],
  ['ordinary',identities.ordinary,'authenticated'],
  ['operator',identities.operator,'authenticated'],
  ['admin',identities.admin,'authenticated'],
  ['superAdmin',identities.superAdmin,'authenticated'],
  ['otherAdmin',identities.otherAdmin,'authenticated'],
  ['platformOwner',identities.platformOwner,'authenticated'],
  ['service_role',null,'service_role'],
]) {
  test(`${name}: FK updates cannot cross tenants, including bypass-RLS callers`,async () => {
    const own = name === 'otherAdmin' ? orgB : orgA;
    const foreignN = own === orgA ? 2 : 1;
    await asRole(db,identity,async () => {
      // Telemetry uses device_id as its PK. Remove the foreign telemetry fixture
      // in this rollback-only probe so its uniqueness cannot mask FK enforcement.
      if (role === 'service_role') await db.query('delete from pod_device_telemetry where device_id=$1',[id(3,foreignN)]);
      for (const [table,column,kind] of referenceUpdates) {
        const sql = `update ${table} set ${column}=$1 where organization_id=$2 returning *`;
        // Operators cannot update devices; ordinary callers cannot see rows.
        // Commands/telemetry have no client UPDATE grants. Assert actual denial
        // or zero rows where appropriate; service_role must hit the real FK.
        const noRows = name === 'ordinary' || (name === 'operator' && ['pod_devices','timeslot_reservations'].includes(table));
        if (noRows) await noRowsOrDenied(db,sql,[id(kind,foreignN),own]);
        else await denied(db,sql,[id(kind,foreignN),own],role === 'service_role' ? ['23503'] : ['42501','23503']);
      }
      await db.exec('reset role');
      assert.equal((await db.query('select device_id from pod_device_commands where organization_id=$1',[own])).rows[0].device_id,id(3,own === orgA ? 1 : 2));
    },{role});
  });
}

for (const [name,identity,role] of [['platformOwner',identities.platformOwner,'authenticated'],['service_role',null,'service_role']]) {
  test(`${name}: null organization cannot bypass tenant integrity`,async () => {
    await asRole(db,identity,async () => {
      for (const table of tenantTables.filter((t) => t !== 'organizations')) {
        await denied(db,`update ${table} set organization_id=null where organization_id=$1`,[orgA],['42501','23514','23502']);
      }
      await denied(db,"insert into experiences(organization_id,name) values(null,'No owner')",[],['23514']);
      await denied(db,"insert into customer_bookings(organization_id,event_id,experience_id,booking_code,guest_name,guest_email,timeslot) values(null,$1,$2,'NO-OWNER','Synthetic','test@example.test','10:30-11:00')",[id(4,1),id(5,2)],['23514']);
    },{role});
  });

  test(`${name}: cross-tenant inserts fail even when both tenants are visible`,async () => {
    await asRole(db,identity,async () => {
      for (const [sql,params] of [
        ["insert into pod_device_commands(organization_id,device_id,command) values($1,$2,'pause')",[orgA,id(3,2)]],
        ['insert into pod_devices(organization_id,pod_id) values($1,$2)',[orgA,id(2,2)]],
        ['insert into event_pods(organization_id,event_id,pod_id) values($1,$2,$3)',[orgA,id(4,1),id(2,2)]],
        ['insert into event_experiences(organization_id,event_id,experience_id) values($1,$2,$3)',[orgA,id(4,1),id(5,2)]],
        ["insert into timeslot_reservations(organization_id,event_id,guest_name,film) values($1,$2,'Synthetic','Synthetic')",[orgA,id(4,2)]],
        ["insert into setup_requests(organization_id,pod_id,guest_name,requested_by) values($1,$2,'Synthetic','Synthetic')",[orgA,id(2,2)]],
        ["insert into customer_bookings(organization_id,event_id,experience_id,booking_code,guest_name,guest_email,timeslot) values($1,$2,$3,'FORGED-RELATION','Synthetic','test@example.test','10:30-11:00')",[orgA,id(4,2),id(5,2)]],
      ]) await denied(db,sql,params,role === 'service_role' ? ['23503'] : ['23503','42501']);
    },{role});
  });
}

test('service_role cannot reassign a referenced parent to a different tenant',async () => {
  await asRole(db,null,async () => {
    for (const table of ['pods','pod_devices','experiences','timeslot_events','timeslot_reservations']) {
      await denied(db,`update ${table} set organization_id=$1 where organization_id=$2`,[orgB,orgA],['23503']);
    }
  },{role:'service_role'});
});

test('native composite FK delete actions preserve owner IDs on optional references',async () => {
  await asRole(db,null,async () => {
    await db.query('delete from pods where id=$1',[id(2,1)]);
    assert.deepEqual((await db.query('select organization_id,pod_id from pod_devices where id=$1',[id(3,1)])).rows,[{organization_id:orgA,pod_id:null}]);
    assert.deepEqual((await db.query('select organization_id,pod_id from customer_bookings where id=$1',[id(8,1)])).rows,[{organization_id:orgA,pod_id:null}]);
    await db.query('delete from timeslot_reservations where id=$1',[id(6,1)]);
    assert.deepEqual((await db.query('select organization_id,reservation_id from customer_bookings where id=$1',[id(8,1)])).rows,[{organization_id:orgA,reservation_id:null}]);
  },{role:'service_role'});
});

test('full-schema paid booking finalization and expiry preserve new relationship constraints',async () => {
  await asRole(db,null,async () => {
    await db.query('update timeslot_events set requires_prepayment=true,default_ticket_price=5 where id=$1',[id(4,1)]);
    const allocate = async (slot) => (await db.query('select allocate_customer_booking($1::jsonb) as result',[JSON.stringify({
      token:'synthetic-token-1',experience_id:id(5,1),guest_name:'Paid Synthetic',guest_email:'paid@example.test',timeslot:slot,mode:'payment',
    })])).rows[0].result.booking.booking_id;
    const paid = await allocate('10:30-11:00');
    await db.query("select bind_booking_checkout($1,'cs_schema_paid')",[paid]);
    const finalized = (await db.query("select finalize_booking_payment($1,'cs_schema_paid',500,'eur') as result",[paid])).rows[0].result;
    assert.equal(finalized.status,'confirmed');
    await denied(db,'update booking_payment_intents set organization_id=$1 where booking_id=$2',[orgB,paid],['23503']);
    await denied(db,'update booking_request_keys set organization_id=$1 where booking_id=$2',[orgB,paid],['23503']);
    const expiring = await allocate('11:00-11:30');
    await db.query("select bind_booking_checkout($1,'cs_schema_expired')",[expiring]);
    await db.query("select expire_booking_checkout($1,'cs_schema_expired')",[expiring]);
    assert.deepEqual((await db.query('select status,reservation_id,pod_id,organization_id from customer_bookings where id=$1',[expiring])).rows,
      [{status:'expired',reservation_id:null,pod_id:null,organization_id:orgA}]);
  },{role:'service_role'});
});

test('cron owner keeps internal execution; all API roles are denied and search_path is pinned',async () => {
  for (const role of ['anon','authenticated','service_role']) {
    await asRole(db,null,async () => { await denied(db,'select trigger_process_email_queue()'); },{role});
  }
  const metadata = (await db.query("select has_function_privilege(current_user,oid,'EXECUTE') as owner_exec,proconfig from pg_proc where oid='public.trigger_process_email_queue()'::regprocedure")).rows[0];
  assert.equal(metadata.owner_exec,true);
  assert.ok(metadata.proconfig.includes('search_path=pg_catalog'));
  assert.equal((await db.query("select count(*)::integer as n from cron.job where jobname='process-email-queue' and command like '%trigger_process_email_queue%'")).rows[0].n,1);
});

test('forward migration preserves dirty historical rows and blocks new malformed relationships',async () => {
  const upgrade = await createSchema({seed:false,beforeMigration:async (connection,name) => {
    if (name !== '20261013043626_enforce_tenant_schema_boundaries.sql') return;
    await seedTenants(connection);
    await connection.query('update pod_devices set pod_id=$1 where id=$2',[id(2,2),id(3,1)]);
    await connection.query("insert into experiences(id,organization_id,name) values($1,null,'Historical synthetic unowned')",[id(5,100)]);
  }});
  try {
    assert.equal((await upgrade.db.query('select pod_id from pod_devices where id=$1',[id(3,1)])).rows[0].pod_id,id(2,2));
    assert.equal((await upgrade.db.query('select organization_id from experiences where id=$1',[id(5,100)])).rows[0].organization_id,null);
    const constraints = (await upgrade.db.query("select convalidated from pg_constraint where conname like '%tenant_fk' or conname like '%organization_required'")).rows;
    assert.ok(constraints.length >= 30);
    assert.ok(constraints.every((constraint) => constraint.convalidated === false));
    await asRole(upgrade.db,null,async () => {
      // Repair is permitted; restoring the bad relationship is not.
      await upgrade.db.query('update pod_devices set pod_id=$1 where id=$2',[id(2,1),id(3,1)]);
      await denied(upgrade.db,'update pod_devices set pod_id=$1 where id=$2',[id(2,2),id(3,1)],['23503']);
      await denied(upgrade.db,"insert into experiences(name) values('New unowned')",[],['23514']);
    },{role:'service_role'});
  } finally { await upgrade.db.close(); }
});
