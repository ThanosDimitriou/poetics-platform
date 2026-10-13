import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createSchema, asRole, denied, id, identities, orgA, orgB } from './schema-harness.mjs';

let db;
before(async () => { ({ db } = await createSchema()); });
after(async () => { await db?.close(); });
const issueSql = 'select public.issue_device_pair_code($1,$2,$3,$4) as result';
async function issue(connection, organization = orgA, pod = id(2, 1), device = null) {
  return (await connection.query(issueSql, [organization, pod, 'quest_3', device])).rows[0].result;
}
async function begin(connection, code, claim = crypto.randomUUID()) {
  const result = (await connection.query('select public.begin_device_pairing($1,$2) as result', [code, claim])).rows[0].result;
  return { ...result, claim };
}
async function finish(connection, device, claim) {
  return (await connection.query('select public.finish_device_pairing($1,$2,$3,$4,$5,$6) as result', [device, claim, 'a'.repeat(64), 'Quest serial', 'v1', 'quest_3'])).rows[0].result;
}

test('only tenant administrators/hidden platform owner can issue; no raw credential writes', async () => {
  for (const identity of [identities.ordinary, identities.operator, identities.otherAdmin]) {
    await asRole(db, identity, connection => denied(connection, issueSql, [orgA, id(2, 1), 'quest_3', null]));
  }
  await asRole(db, identities.admin, async connection => {
    await denied(connection, issueSql, [orgB, id(2, 2), 'quest_3', null]);
    await denied(connection, issueSql, [orgA, id(2, 2), 'quest_3', null]);
    await denied(connection, "insert into pod_devices(organization_id,pair_code) values($1,'DEADBEEF')", [orgA]);
    await denied(connection, "update pod_devices set pair_code='DEADBEEF' where id=$1", [id(3, 1)]);
    await denied(connection, "update pod_devices set device_token_hash='forged',paired_at=now() where id=$1", [id(3, 1)]);
    await denied(connection, 'select * from pairing_private.enrollments');
    await denied(connection, 'select public.begin_device_pairing($1,$2)', ['DEADBEEF', crypto.randomUUID()]);
  });
  await asRole(db, identities.platformOwner, async connection => assert.equal((await issue(connection, orgB, id(2, 2))).status, 'issued'));
});

test('server-issued 8-hex code expires in ten minutes and is not stored in public rows', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    assert.match(issued.pair_code, /^[0-9A-F]{8}$/);
    const delta = Date.parse(issued.expires_at) - Date.now();
    assert.ok(delta > 9 * 60_000 && delta <= 10 * 60_000 + 1000);
    const row = (await connection.query('select pair_code,pair_code_expires_at,pod_id,pairing_pod_id from pod_devices where id=$1', [issued.device_id])).rows[0];
    assert.equal(row.pair_code, null);
    assert.equal(row.pod_id, null);
    assert.equal(row.pairing_pod_id, id(2, 1));
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, issued.pair_code)).status, 'claimed');
  });
});

test('expired and legacy codes without private expiry cannot be claimed', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    await connection.exec('reset role');
    await connection.query("update pairing_private.enrollments set issued_at=clock_timestamp()-interval '20 minutes',expires_at=clock_timestamp()-interval '10 minutes' where device_id=$1", [issued.device_id]);
    await connection.query("insert into pod_devices(organization_id,pair_code) values($1,'CAFEBABE')", [orgA]);
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, issued.pair_code)).status, 'expired');
    assert.equal((await begin(connection, 'CAFEBABE')).status, 'not_found');
    assert.equal((await begin(connection, '123456')).status, 'invalid');
  });
});

test('malformed codes consume no budget; anonymous prefix keys have a fixed 256-row bound', async () => {
  await asRole(db, null, async connection => {
    for (const code of [null, '', 'not-valid', '123456', 'A'.repeat(100)]) assert.equal((await begin(connection, code)).status, 'invalid');
    await connection.exec('reset role');
    assert.equal((await connection.query('select count(*)::int as count from pairing_private.attempt_budgets')).rows[0].count, 0);
    await connection.exec('set local role service_role');
    for (let prefix = 0; prefix < 256; prefix++) {
      assert.equal((await begin(connection, prefix.toString(16).padStart(2, '0').toUpperCase() + '000000')).status, 'not_found');
    }
    await connection.exec('reset role');
    assert.equal((await connection.query('select count(*)::int as count from pairing_private.attempt_budgets')).rows[0].count, 256);
    assert.equal((await connection.query("select count(*)::int as count from pairing_private.attempt_budgets where budget_key='claim:global'")).rows[0].count, 0);
  }, { role: 'service_role' });
});

test('one flooded prefix cannot spend global budget or block a legitimate different prefix', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    const prefix = issued.pair_code.startsWith('AA') ? 'BB' : 'AA';
    await connection.exec('set local role service_role');
    for (let attempt = 0; attempt < 8; attempt++) assert.equal((await begin(connection, prefix + '000000')).status, 'not_found');
    for (let attempt = 0; attempt < 10; attempt++) assert.equal((await begin(connection, prefix + '000001')).status, 'throttled');
    assert.equal((await begin(connection, issued.pair_code)).status, 'claimed');
    await connection.exec('reset role');
    assert.equal((await connection.query("select attempts from pairing_private.attempt_budgets where budget_key='claim:global'")).rows[0].attempts, 1);
  });
});

test('per-organization mint limits isolate tenants and do not consume the global cap on rejection', async () => {
  await asRole(db, identities.platformOwner, async connection => {
    const a = await issue(connection, orgA, id(2, 1));
    const b = await issue(connection, orgB, id(2, 2));
    await connection.exec('reset role');
    await connection.query('insert into pairing_private.attempt_budgets values($1,clock_timestamp(),20)', ['claim:org:' + orgA]);
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, a.pair_code)).status, 'throttled');
    assert.equal((await begin(connection, b.pair_code)).status, 'claimed');
    await connection.exec('reset role');
    assert.equal((await connection.query("select attempts from pairing_private.attempt_budgets where budget_key='claim:global'")).rows[0].attempts, 1);
  });
});

test('known-code retries remain limited to five mint attempts and a last-resort global cap', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    await connection.exec('set local role service_role');
    for (let attempt = 0; attempt < 5; attempt++) {
      const claim = await begin(connection, issued.pair_code);
      assert.equal(claim.status, 'claimed');
      await connection.query('select release_device_pairing($1,$2)', [issued.device_id, claim.claim]);
    }
    assert.equal((await begin(connection, issued.pair_code)).status, 'throttled');
    await connection.exec('reset role');
    assert.equal((await connection.query("select attempts from pairing_private.attempt_budgets where budget_key='claim:global'")).rows[0].attempts, 5);
  });
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    await connection.exec('reset role');
    await connection.query("insert into pairing_private.attempt_budgets values('claim:global',clock_timestamp(),60)");
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, issued.pair_code)).status, 'throttled');
  });
});

test('claim CAS has one winner (PGlite serializes requests; native multi-connection contention still required)', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    await connection.exec('set local role service_role');
    assert.equal((await finish(connection, issued.device_id, null)).status, 'used');
    const results = await Promise.all([begin(connection, issued.pair_code), begin(connection, issued.pair_code)]);
    assert.equal(results.filter(result => result.status === 'claimed').length, 1);
    assert.equal(results.filter(result => result.status === 'busy').length, 1);
    const winner = results.find(result => result.status === 'claimed');
    assert.equal((await finish(connection, issued.device_id, winner.claim)).status, 'paired');
    assert.equal((await begin(connection, issued.pair_code)).status, 'used');
    assert.equal((await finish(connection, issued.device_id, winner.claim)).status, 'used');
    await connection.exec('reset role');
    assert.equal((await connection.query("select attempts from pairing_private.attempt_budgets where budget_key='claim:global'")).rows[0].attempts, 1);
  });
});

test('deleting a target pod invalidates its pending enrollment rather than creating a spare credential', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    await connection.query('delete from pods where id=$1', [id(2, 1)]);
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, issued.pair_code)).status, 'not_found');
  });
});

test('mint-failure release permits retry with same stable Auth identity; stale claimant cannot finish', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    await connection.exec('set local role service_role');
    const first = await begin(connection, issued.pair_code);
    await connection.query('select public.release_device_pairing($1,$2)', [issued.device_id, first.claim]);
    const retry = await begin(connection, issued.pair_code);
    assert.equal(retry.status, 'claimed');
    assert.equal(first.auth_user_id, retry.auth_user_id);
    assert.equal((await finish(connection, issued.device_id, first.claim)).status, 'used');
    assert.equal((await finish(connection, issued.device_id, retry.claim)).status, 'paired');
  });
});

test('regeneration rejects active claims and reuses the same row after expiry with a fresh code', async () => {
  await asRole(db, identities.admin, async connection => {
    const first = await issue(connection);
    await connection.exec('set local role service_role');
    const claim = await begin(connection, first.pair_code);
    await connection.exec('set local role authenticated');
    assert.equal((await issue(connection)).status, 'busy');
    await connection.exec('set local role service_role');
    await connection.query('select release_device_pairing($1,$2)', [first.device_id, claim.claim]);
    await connection.exec('reset role');
    await connection.query("update pairing_private.enrollments set issued_at=clock_timestamp()-interval '20 minutes',expires_at=clock_timestamp()-interval '10 minutes' where device_id=$1", [first.device_id]);
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, first.pair_code)).status, 'expired');
    await connection.exec('set local role authenticated');
    const renewed = await issue(connection);
    assert.equal(renewed.device_id, first.device_id);
    assert.notEqual(renewed.pair_code, first.pair_code);
    assert.ok(Date.parse(renewed.expires_at) > Date.now());
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, first.pair_code)).status, 'not_found');
    assert.equal((await begin(connection, renewed.pair_code)).status, 'claimed');
  });
});

test('expired claim lease can recover but a code expiring during Auth mint cannot finalize', async () => {
  await asRole(db, identities.admin, async connection => {
    const issued = await issue(connection);
    await connection.exec('set local role service_role');
    const first = await begin(connection, issued.pair_code);
    await connection.exec('reset role');
    await connection.query("update pairing_private.enrollments set claim_expires_at=clock_timestamp()-interval '1 second' where device_id=$1", [issued.device_id]);
    await connection.exec('set local role service_role');
    const retry = await begin(connection, issued.pair_code);
    assert.equal(retry.status, 'claimed');
    assert.equal(retry.auth_user_id, first.auth_user_id);
    assert.equal((await finish(connection, issued.device_id, first.claim)).status, 'used');
    await connection.exec('reset role');
    await connection.query("update pairing_private.enrollments set issued_at=clock_timestamp()-interval '20 minutes',expires_at=clock_timestamp()-interval '10 minutes' where device_id=$1", [issued.device_id]);
    await connection.exec('set local role service_role');
    assert.equal((await finish(connection, issued.device_id, retry.claim)).status, 'expired');
    const pending = (await connection.query('select paired_at,device_token_hash from pod_devices where id=$1', [issued.device_id])).rows[0];
    assert.equal(pending.paired_at, null); assert.equal(pending.device_token_hash, null);
  });
});

test('reissue reuses pending row, keeps original token valid, and retires its audit row only after replacement', async () => {
  await asRole(db, identities.admin, async connection => {
    await connection.exec('reset role');
    await connection.query("update pod_devices set paired_at=now(),device_token_hash=$2 where id=$1", [id(3, 1), 'b'.repeat(64)]);
    await connection.exec('set local role authenticated');
    const first = await issue(connection);
    const issued = await issue(connection);
    assert.equal(first.device_id, issued.device_id);
    assert.notEqual(first.pair_code, issued.pair_code);
    assert.notEqual(issued.device_id, id(3, 1));
    let previous = (await connection.query('select pod_id,device_token_hash from pod_devices where id=$1', [id(3, 1)])).rows[0];
    assert.equal(previous.pod_id, id(2, 1)); assert.equal(previous.device_token_hash, 'b'.repeat(64));
    await connection.exec('set local role service_role');
    assert.equal((await begin(connection, first.pair_code)).status, 'not_found');
    const claim = await begin(connection, issued.pair_code);
    assert.equal((await finish(connection, issued.device_id, claim.claim)).status, 'paired');
    previous = (await connection.query('select pod_id,device_token_hash,retired_at,replaced_by_device_id from pod_devices where id=$1', [id(3, 1)])).rows[0];
    assert.equal(previous.pod_id, null); assert.equal(previous.device_token_hash, null);
    assert.ok(previous.retired_at); assert.equal(previous.replaced_by_device_id, issued.device_id);
    assert.equal((await connection.query('select count(*)::int as count from pod_devices where organization_id=$1 and retired_at is null', [orgA])).rows[0].count, 1);
    assert.equal((await connection.query('select count(*)::int as count from pod_device_commands where device_id=$1', [id(3, 1)])).rows[0].count, 1);
    assert.equal((await connection.query('select count(*)::int as count from pod_device_telemetry where device_id=$1', [id(3, 1)])).rows[0].count, 1);
    await connection.exec('set local role authenticated');
    await denied(connection, issueSql, [orgA, null, 'quest_3', id(3, 1)]);
  });
});

test('re-pairing a spare headset reuses its pending enrollment and retires the original spare', async () => {
  await asRole(db, identities.admin, async connection => {
    await connection.exec('reset role');
    await connection.query("update pod_devices set pod_id=null,paired_at=now(),device_token_hash=$2 where id=$1", [id(3, 1), 'c'.repeat(64)]);
    await connection.exec('set local role authenticated');
    const first = await issue(connection, orgA, null, id(3, 1));
    const issued = await issue(connection, orgA, null, id(3, 1));
    assert.equal(first.device_id, issued.device_id);
    await connection.exec('set local role service_role');
    const claim = await begin(connection, issued.pair_code);
    assert.equal((await finish(connection, issued.device_id, claim.claim)).status, 'paired');
    const old = (await connection.query('select retired_at,replaced_by_device_id from pod_devices where id=$1', [id(3, 1)])).rows[0];
    assert.ok(old.retired_at); assert.equal(old.replaced_by_device_id, issued.device_id);
    assert.equal((await connection.query('select count(*)::int as count from pod_devices where organization_id=$1 and retired_at is null', [orgA])).rows[0].count, 1);
  });
});
