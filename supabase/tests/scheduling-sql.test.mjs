// Executes migrations/RPCs/triggers/RLS on PostgreSQL-in-WASM, not JS mocks.
// Single-connection rollback/permission evidence; not native lock contention.
import { before, after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createSchema, asRole, denied, identities, orgA, orgB, id } from './schema-harness.mjs';

let db, source;
const event = id(4, 1), reservation = id(6, 1), pod = id(2, 1), targetPod = id(2, 3);
const rpc = 'select set_schedule_assignment($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::uuid,$6::text,$7::uuid,$8::bigint) as assignment';
const args = (changes = {}) => {
  const x = { org: orgA, event, reservation, from: pod, to: pod, timeslot: '10:30-11:00', expectedId: source.id, revision: source.revision, ...changes };
  return [x.org, x.event, x.reservation, x.from, x.to, x.timeslot, x.expectedId, x.revision];
};
const assignments = async conn => (await conn.query('select * from timeslot_assignments where event_id=$1 order by id', [event])).rows;

before(async () => {
  ({ db } = await createSchema());
  source = (await db.query('select * from timeslot_assignments where reservation_id=$1', [reservation])).rows[0];
  await db.query("insert into pods(id,organization_id,name) values($1,$2,'Second local pod')", [targetPod,orgA]);
  await db.query("insert into timeslot_reservations(id,organization_id,event_id,guest_name,film) values($1,$2,$3,'Other guest','Film')", [id(6,3),orgA,event]);
  await db.query("insert into timeslot_assignments(organization_id,event_id,reservation_id,pod_id,timeslot,ticket_price) values($1,$2,$3,$4,'10:00-10:30',17)", [orgA,event,id(6,3),targetPod]);
  await db.query("insert into timeslot_events(id,organization_id,name,event_date,start_time,end_time,time_zone) values($1,$2,'Other same-tenant event',current_date+8,'10:00','12:00','UTC')", [id(4,3),orgA]);
  await db.query("insert into timeslot_reservations(id,organization_id,event_id,guest_name,film) values($1,$2,$3,'Other day guest','Film')", [id(6,4),orgA,id(4,3)]);
  await db.query("insert into timeslot_blocked_slots(organization_id,event_id,pod_id,timeslot) values($1,$2,$3,'11:30-12:00')", [orgA,id(4,3),pod]);
});
after(async () => { await db?.close(); });

test('replacement into a blocked slot fails with 23505 and preserves original id, price, revision and position', async () => {
  await asRole(db, identities.admin, async conn => {
    const before = await assignments(conn);
    await denied(conn, rpc, args({ timeslot: '11:30-12:00' }), ['23505']);
    assert.deepEqual(await assignments(conn), before);
  });
});

test('move onto another reservation rejects rather than partially swapping/deleting either assignment', async () => {
  await asRole(db, identities.admin, async conn => {
    const before = await assignments(conn);
    await denied(conn, rpc, args({ to: targetPod, timeslot: '10:00-10:30' }), ['23505']);
    assert.deepEqual(await assignments(conn), before);
  });
});

test('successful replacement/move preserves assignment identity and ticket price and advances revision', async () => {
  await asRole(db, identities.admin, async conn => {
    const { rows: [row] } = await conn.query(rpc, args({ to: targetPod }));
    assert.equal(row.assignment.id, source.id);
    assert.equal(row.assignment.ticket_price, Number(source.ticket_price));
    assert.equal(row.assignment.pod_id, targetPod);
    assert.equal(row.assignment.timeslot, '10:30-11:00');
    assert.equal(row.assignment.revision, Number(source.revision) + 1);
  });
});

test('stale revision, ABA position and stale absence cannot overwrite a newer schedule', async () => {
  await asRole(db, identities.admin, async conn => {
    const moved = (await conn.query(rpc, args())).rows[0].assignment;
    await conn.query(rpc, args({ timeslot: source.timeslot, revision: moved.revision }));
    const before = await assignments(conn);
    await denied(conn, rpc, args({ timeslot: '11:00-11:30' }), ['40001']);
    await denied(conn, rpc, args({ expectedId: null, revision: null }), ['40001']);
    assert.deepEqual(await assignments(conn), before);
  });
});

test('cross-tenant and cross-event IDs reject before modifying any source', async () => {
  await asRole(db, identities.admin, async conn => {
    const before = await assignments(conn);
    await denied(conn, rpc, args({ org: orgB, event: id(4,2) }));
    await denied(conn, rpc, args({ to: id(2,2) }));
    await denied(conn, rpc, args({ reservation: id(6,2) }), ['40001']);
    await denied(conn, rpc, args({ reservation: id(6,4) }), ['40001']);
    assert.deepEqual(await assignments(conn), before);
  });
});

test('new assignment uses expected absence; replay cannot replace an intervening assignment', async () => {
  await asRole(db, identities.admin, async conn => {
    const parameters = args({ event: id(4,3), reservation: id(6,4), expectedId: null, revision: null });
    const added = (await conn.query(rpc, parameters)).rows[0].assignment;
    assert.equal(added.revision, 1);
    assert.equal(added.reservation_id, id(6,4));
    await denied(conn, rpc, parameters, ['40001']);
    assert.equal((await conn.query('select id from timeslot_assignments where id=$1', [added.id])).rows.length, 1);
  });
});

test('scoped unblocking leaves the same pod/time blocked in another event', async () => {
  await asRole(db, identities.admin, async conn => {
    const removed = await conn.query("delete from timeslot_blocked_slots where organization_id=$1 and event_id=$2 and pod_id=$3 and timeslot='11:30-12:00' returning id", [orgA,event,pod]);
    assert.equal(removed.rows.length, 1);
    assert.equal((await conn.query("select id from timeslot_blocked_slots where event_id=$1 and pod_id=$2 and timeslot='11:30-12:00'", [id(4,3),pod])).rows.length, 1);
  });
});

test('station operator can read but cannot call RPC or mutate scheduling tables directly', async () => {
  await asRole(db, identities.operator, async conn => {
    assert.ok((await assignments(conn)).length > 0);
    await denied(conn, rpc, args());
    await denied(conn, 'select clear_event_schedule($1,$2)', [orgA,event]);
    assert.deepEqual((await conn.query('delete from timeslot_assignments where id=$1 returning id', [source.id])).rows, []);
    assert.deepEqual((await conn.query("update timeslot_reservations set guest_name='Changed' where id=$1 returning id", [reservation])).rows, []);
    assert.deepEqual((await conn.query('delete from timeslot_blocked_slots where event_id=$1 returning id', [event])).rows, []);
  });
});

test('hidden platform owner can edit selected organization without a synthetic membership', async () => {
  await asRole(db, identities.platformOwner, async conn => {
    assert.equal((await conn.query(rpc, args())).rows[0].assignment.id, source.id);
  });
});

test('explicit unassignment requires the expected revision; a repeated stale delete fails', async () => {
  await asRole(db, identities.admin, async conn => {
    await conn.query(rpc, args({ timeslot: null }));
    assert.equal((await assignments(conn)).some(row => row.id === source.id), false);
    await denied(conn, rpc, args({ timeslot: null }), ['40001']);
  });
});

test('clear schedule rolls back earlier deletes if a later delete fails', async () => {
  await db.exec(`create function public.test_reject_schedule_clear() returns trigger language plpgsql as $$
    begin raise exception 'forced blocked-slot failure' using errcode='23514'; end $$;
    create trigger test_reject_schedule_clear before delete on public.timeslot_blocked_slots
    for each row execute function public.test_reject_schedule_clear();`);
  try {
    await asRole(db, identities.admin, async conn => {
      const before = await assignments(conn);
      await denied(conn, 'select clear_event_schedule($1,$2)', [orgA,event], ['23514']);
      assert.deepEqual(await assignments(conn), before);
      assert.equal((await conn.query('select id from timeslot_reservations where id=$1', [reservation])).rows.length, 1);
    });
  } finally {
    await db.exec('drop trigger test_reject_schedule_clear on public.timeslot_blocked_slots; drop function public.test_reject_schedule_clear();');
  }
});

test('clear schedule is restricted to the requested tenant/event', async () => {
  await asRole(db, identities.platformOwner, async conn => {
    await conn.query('select clear_event_schedule($1,$2)', [orgA,event]);
    assert.deepEqual(await assignments(conn), []);
    assert.equal((await conn.query('select id from timeslot_assignments where event_id=$1', [id(4,2)])).rows.length, 1);
  });
});
