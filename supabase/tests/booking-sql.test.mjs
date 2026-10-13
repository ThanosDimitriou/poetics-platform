// Actual PostgreSQL execution via PGlite, with no Supabase/Stripe network.
// PGLITE_MODULE=/absolute/path/to/pglite/dist/index.js node --test this-file
// This validates SQL/permissions/rollback, not multi-connection lock contention.
import { readFile } from 'node:fs/promises';
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const { PGlite } = await import(process.env.PGLITE_MODULE ? pathToFileURL(process.env.PGLITE_MODULE).href : '@electric-sql/pglite');
const db = new PGlite();
const root = new URL('../migrations/', import.meta.url);
const org = '10000000-0000-4000-8000-000000000001';
const otherOrg = '10000000-0000-4000-8000-000000000002';
const event = '20000000-0000-4000-8000-000000000001';
const paidEvent = '20000000-0000-4000-8000-000000000002';
const foreignEvent = '20000000-0000-4000-8000-000000000003';
const exp = '30000000-0000-4000-8000-000000000001';
const foreignExp = '30000000-0000-4000-8000-000000000002';
const pod = '40000000-0000-4000-8000-000000000001';
const foreignPod = '40000000-0000-4000-8000-000000000002';
const series = '50000000-0000-4000-8000-000000000001';
const req = (changes = {}) => ({ token: 'free-token', event_id: event, experience_id: exp, guest_name: 'SQL Guest', guest_email: 'guest@example.test', timeslot: '10:00-10:20', ...changes });

async function call(name, args, casts) {
  const params = args.map((_, i) => `$${i + 1}${casts?.[i] ? `::${casts[i]}` : ''}`).join(',');
  const result = await db.query(`select public.${name}(${params}) as result`, args);
  return result.rows[0].result;
}
const allocate = (input) => call('allocate_customer_booking', [JSON.stringify(input)], ['jsonb']);
const finalize = (id, session = 'cs_sql_paid', amount = 500, currency = 'eur') => call('finalize_booking_payment', [id, session, amount, currency], ['uuid','text','bigint','text']);

before(async () => {
  await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
  const core = await readFile(new URL('000001_core_schema.sql', root), 'utf8');
  const parity = await readFile(new URL('000008_dashboard_parity_tables.sql', root), 'utf8');
  // Use the real baseline table definitions, rather than a fabricated schema.
  // Avoid applying historical imports containing production IDs/guest records.
  for (const table of ['organizations','pods','experiences','timeslot_events','event_experiences','event_pods','booking_tokens','timeslot_reservations','timeslot_assignments','timeslot_blocked_slots','customer_bookings']) {
    const ddl = (core + '\n' + parity).match(new RegExp(`create table if not exists public\\.${table} \\([\\s\\S]*?\\n\\);`));
    assert.ok(ddl, `Missing baseline DDL: ${table}`);
    await db.exec(ddl[0]);
  }
  await db.exec('alter table public.pods add column sort_order integer not null default 0;');
  const codeIndex = parity.match(/create unique index if not exists customer_bookings_booking_code_key[\s\S]*?;/);
  assert.ok(codeIndex, 'Missing real booking-code unique index');
  await db.exec(codeIndex[0]);
  await db.exec(await readFile(new URL('000011_timeslot_labels_text.sql', root), 'utf8'));
  await db.exec(await readFile(new URL('20261013041627_atomic_booking_allocation.sql', root), 'utf8'));
  await db.exec('grant usage on schema public to service_role, anon, authenticated; grant all on all tables in schema public to service_role;');
  await db.query('insert into organizations(id,name) values ($1,$2),($3,$4)', [org,'Local A',otherOrg,'Local B']);
  await db.query('insert into pods(id,organization_id,name) values ($1,$2,$3),($4,$5,$6)', [pod,org,'A',foreignPod,otherOrg,'B']);
  await db.query('insert into experiences(id,organization_id,name) values ($1,$2,$3),($4,$5,$6)', [exp,org,'Film A',foreignExp,otherOrg,'Film B']);
  for (const [id, tenant, prepay] of [[event,org,false],[paidEvent,org,true],[foreignEvent,otherOrg,false]]) {
    await db.query(`insert into timeslot_events(id,organization_id,name,event_date,start_time,end_time,slot_duration_minutes,requires_prepayment,default_ticket_price,series_id)
      values($1,$2,'Local Event',current_date + 1,'10:00','14:00',20,$3,5,$4)`, [id,tenant,prepay,series]);
    await db.query('insert into event_experiences(organization_id,event_id,experience_id) values ($1,$2,$3)', [tenant,id,tenant === org ? exp : foreignExp]);
  }
  await db.query(`insert into booking_tokens(organization_id,event_id,token) values ($1,$2,'free-token'),($1,$3,'paid-token')`, [org,event,paidEvent]);
  await db.query("update timeslot_events set time_zone='UTC'");
  await db.exec('set role service_role;');
});
after(async () => { await db.close(); });

test('RPC is not executable by anon/authenticated; private payment tables are inaccessible', async () => {
  for (const role of ['anon','authenticated']) {
    await db.exec(`set role ${role}`);
    await assert.rejects(allocate(req()), /permission denied/);
    await assert.rejects(db.query('select * from booking_payment_intents'), /permission denied/);
    await assert.rejects(finalize('00000000-0000-4000-8000-000000000000'), /permission denied/);
    await assert.rejects(db.query('select * from booking_event_slot_times($1::uuid,$2::uuid)',[event,org]), /permission denied/);
    await assert.rejects(call('draw_booking_code',[]), /permission denied/);
  }
  await db.exec('set role service_role');
});

test('real SQL rejects cross-tenant event even when series IDs match', async () => {
  await assert.rejects(allocate(req({ event_id: foreignEvent })), /Invalid event selection/);
});

test('real SQL rejects cross-tenant and unlisted experiences', async () => {
  await assert.rejects(allocate(req({ experience_id: foreignExp })), /Invalid experience selection/);
  await db.query('delete from event_experiences where event_id=$1', [event]);
  await assert.rejects(allocate(req()), /Invalid experience selection/);
  await db.query('insert into event_experiences(organization_id,event_id,experience_id) values($1,$2,$3)', [org,event,exp]);
});

test('real SQL rejects free booking of prepayment event and invalid slot/mode', async () => {
  await assert.rejects(allocate(req({ token:'paid-token',event_id:paidEvent })), /Payment required/);
  await assert.rejects(allocate(req({ timeslot:'10:03-10:23' })), /No available future slot/);
  await assert.rejects(allocate(req({ waitlist:true })), /Invalid booking mode/);
});

test('one free booking creates exactly one reservation and assignment; retry returns original', async () => {
  const first = await allocate(req({ idempotency_key:'free-1' }));
  const second = await allocate(req({ idempotency_key:'free-1' }));
  assert.equal(first.booking.booking_id, second.booking.booking_id);
  assert.equal(second.replayed,true);
  assert.match(first.booking.booking_code,/^[0-9]{6}$/);
  assert.equal(second.booking.booking_code,first.booking.booking_code);
  for (const table of ['timeslot_reservations','timeslot_assignments','customer_bookings']) {
    const count = await db.query(`select count(*)::integer as n from ${table}`);
    assert.equal(count.rows[0].n,1);
  }
  await assert.rejects(allocate(req({ idempotency_key:'free-1',guest_name:'Changed Guest' })), /Idempotency key reused/);
});

test('full capacity rejects next customer without orphaning any rows', async () => {
  await assert.rejects(allocate(req({ guest_email:'another@example.test' })), /No available future slot/);
  assert.equal((await db.query('select count(*)::integer as n from timeslot_reservations')).rows[0].n,1);
});

test('forced late booking insert failure rolls back reservation and assignment', async () => {
  await db.exec(`reset role; create function public.test_reject_booking() returns trigger language plpgsql as $$ begin
    if new.guest_name = 'Rollback Guest' then raise exception 'forced insertion failure'; end if; return new; end $$;
    create trigger test_reject before insert on customer_bookings for each row execute function test_reject_booking(); set role service_role;`);
  await assert.rejects(allocate(req({ guest_name:'Rollback Guest',timeslot:'10:20-10:40' })), /forced insertion failure/);
  assert.equal((await db.query("select count(*)::integer as n from timeslot_assignments where timeslot='10:20-10:40'")).rows[0].n,0);
  assert.equal((await db.query("select count(*)::integer as n from timeslot_reservations where guest_name='Rollback Guest'")).rows[0].n,0);
});

test('direct dashboard writes cannot duplicate occupied slots or cross tenants', async () => {
  const reservation = (await db.query('select reservation_id from customer_bookings limit 1')).rows[0].reservation_id;
  await assert.rejects(db.query(`insert into timeslot_assignments(organization_id,event_id,reservation_id,pod_id,timeslot) values($1,$2,$3,$4,'10:00-10:20')`, [org,event,reservation,pod]), /Slot is occupied/);
  await assert.rejects(db.query(`insert into timeslot_blocked_slots(organization_id,event_id,pod_id,timeslot) values($1,$2,$3,'10:00-10:20')`, [org,event,pod]), /Slot is occupied/);
  await assert.rejects(db.query(`insert into timeslot_blocked_slots(organization_id,event_id,pod_id,timeslot) values($1,$2,$3,'10:20-10:40')`, [org,event,foreignPod]), /Invalid tenant relationship/);
});

test('checkout holds capacity before payment and binds exactly one session', async () => {
  const result = await allocate(req({ token:'paid-token',event_id:paidEvent,mode:'payment',idempotency_key:'paid-1' }));
  assert.equal(result.booking.status,'payment_pending');
  assert.equal(result.payment.amount_cents,500);
  await assert.rejects(allocate(req({ token:'paid-token',event_id:paidEvent,mode:'payment',guest_email:'other@example.test' })), /No available future slot/);
  await call('bind_booking_checkout',[result.booking.booking_id,'cs_sql_paid'],['uuid','text']);
  await call('bind_booking_checkout',[result.booking.booking_id,'cs_sql_paid'],['uuid','text']);
  await assert.rejects(call('bind_booking_checkout',[result.booking.booking_id,'cs_wrong'],['uuid','text']), /Checkout already bound/);
});

test('paid finalization verifies durable session, amount, currency and tenant binding', async () => {
  const id = (await db.query('select booking_id from booking_payment_intents')).rows[0].booking_id;
  await assert.rejects(finalize(id,'cs_wrong'), /Payment does not match booking/);
  await assert.rejects(finalize(id,'cs_sql_paid',1), /Payment does not match booking/);
  await assert.rejects(finalize(id,'cs_sql_paid',500,'usd'), /Payment does not match booking/);
  const first = await finalize(id);
  const stamp = (await db.query('select paid_at from booking_payment_intents where booking_id=$1',[id])).rows[0].paid_at;
  const second = await finalize(id);
  assert.equal(first.booking_id,id);
  assert.equal(second.status,'confirmed');
  assert.deepEqual((await db.query('select paid_at from booking_payment_intents where booking_id=$1',[id])).rows[0].paid_at,stamp);
  await call('expire_booking_checkout',[id,'cs_sql_paid'],['uuid','text']);
  assert.equal((await db.query('select status from customer_bookings where id=$1',[id])).rows[0].status,'confirmed');
});

test('expired checkout releases its capacity atomically and cannot later finalize', async () => {
  const result = await allocate(req({ token:'paid-token',event_id:paidEvent,mode:'payment',timeslot:'10:20-10:40',idempotency_key:'expire-1' }));
  const id = result.booking.booking_id;
  await call('bind_booking_checkout',[id,'cs_expired'],['uuid','text']);
  await assert.rejects(call('expire_booking_checkout',[id,'cs_wrong'],['uuid','text']), /Checkout does not match booking/);
  await call('expire_booking_checkout',[id,'cs_expired'],['uuid','text']);
  await call('expire_booking_checkout',[id,'cs_expired'],['uuid','text']);
  assert.equal((await db.query('select status from customer_bookings where id=$1',[id])).rows[0].status,'expired');
  assert.equal((await db.query("select count(*)::integer as n from timeslot_assignments where event_id=$1 and timeslot='10:20-10:40'",[paidEvent])).rows[0].n,0);
  await assert.rejects(finalize(id,'cs_expired'), /Booking hold unavailable/);
  await allocate(req({ token:'paid-token',event_id:paidEvent,mode:'payment',timeslot:'10:20-10:40',idempotency_key:'expire-2' }));
});

test('transactionally cleans abandoned checkout holds before allocating replacement', async () => {
  const result = await allocate(req({ token:'paid-token',event_id:paidEvent,mode:'payment',timeslot:'10:40-11:00',idempotency_key:'abandoned-1' }));
  await db.query("update booking_payment_intents set expires_at=now()-interval '1 minute' where booking_id=$1",[result.booking.booking_id]);
  const replacement = await allocate(req({ token:'paid-token',event_id:paidEvent,mode:'payment',timeslot:'10:40-11:00',idempotency_key:'abandoned-2' }));
  assert.notEqual(replacement.booking.booking_id,result.booking.booking_id);
  assert.equal((await db.query('select status from customer_bookings where id=$1',[result.booking.booking_id])).rows[0].status,'expired');
});

test('simultaneous caller attempts converge on capacity and idempotency (single SQL connection)', async () => {
  // PGlite queues these calls; native advisory-lock contention is covered by
  // booking-races.py rather than claimed by this single-connection test.
  const capacity = await Promise.allSettled(Array.from({length:12}, (_,i) => allocate(req({timeslot:'11:00-11:20',idempotency_key:`caller-${i}`,guest_email:`caller${i}@example.test`}))));
  assert.equal(capacity.filter((r) => r.status === 'fulfilled').length,1);
  assert.equal(capacity.filter((r) => r.status === 'rejected' && /No available future slot/.test(r.reason.message)).length,11);
  const retry = await Promise.all(Array.from({length:8}, () => allocate(req({timeslot:'11:20-11:40',idempotency_key:'duplicate-callers'}))));
  assert.equal(new Set(retry.map((r) => r.booking.booking_id)).size,1);
});

test('payment retries preserve immutable Stripe input despite event edits', async () => {
  const input = req({token:'paid-token',event_id:paidEvent,mode:'payment',timeslot:'11:00-11:20',idempotency_key:'snapshot',checkout_origin:'https://booking.example.test'});
  const first = await allocate(input);
  await db.query("update timeslot_events set name='Changed',default_ticket_price=10 where id=$1",[paidEvent]);
  const retry = await allocate(input);
  assert.equal(retry.payment.amount_cents,first.payment.amount_cents);
  assert.deepEqual(retry.payment.checkout_snapshot,first.payment.checkout_snapshot);
});

test('cancelled pending booking cannot be resurrected by paid fulfillment', async () => {
  const result = await allocate(req({token:'paid-token',event_id:paidEvent,mode:'payment',timeslot:'11:20-11:40',idempotency_key:'cancelled-payment'}));
  const id = result.booking.booking_id;
  await call('bind_booking_checkout',[id,'cs_cancelled'],['uuid','text']);
  await db.query("update customer_bookings set status='cancelled' where id=$1",[id]);
  await assert.rejects(finalize(id,'cs_cancelled',result.payment.amount_cents), /Booking hold unavailable/);
});

async function timeEvent({ zone = 'UTC', day = 'current_date + 1', start = '10:00', end = '14:00', mode = 'timeslot', prepay = false } = {}) {
  const { rows: [row] } = await db.query(`insert into timeslot_events(organization_id,name,event_date,start_time,end_time,slot_duration_minutes,booking_mode,requires_prepayment,default_ticket_price)
    values($1,'Clock regression',${day},$2::time,$3::time,20,$4,$5,5) returning id`, [org,start,end,mode,prepay]);
  // Assigned explicitly by the fixture, never inferred from the test host zone.
  await db.query('update timeslot_events set time_zone=$2 where id=$1', [row.id,zone]);
  await db.query('insert into event_experiences(organization_id,event_id,experience_id) values($1,$2,$3)',[org,row.id,exp]);
  await db.query('insert into booking_tokens(organization_id,event_id,token) values($1,$2,$3)',[org,row.id,row.id]);
  return (changes = {}) => req({token:row.id,event_id:row.id,...changes});
}

test('missing venue time zone fails closed instead of assuming UTC or caller zone', async () => {
  const input = await timeEvent({zone:null});
  await assert.rejects(allocate(input({time_zone:'Europe/Athens',client_local_date:'2000-01-01',client_local_time:'00:00'})), /Event time zone must be configured/);
});

test('clearly expired events reject both ordinary and walk-in bookings despite forged clocks', async () => {
  for (const mode of ['timeslot','waitlist']) {
    const input = await timeEvent({day:'current_date - 2',mode});
    await assert.rejects(allocate(input({waitlist:mode === 'waitlist',client_now:'2000-01-01T00:00:00Z',client_local_date:'2000-01-01',client_local_time:'00:00'})), /Event has ended/);
  }
});

test('past slots in a still-open event are rejected using venue time and server clock', async () => {
  const {rows:[clock]} = await db.query(`select (clock_timestamp() at time zone 'UTC')::date::text as day,
    to_char(clock_timestamp() at time zone 'UTC' - interval '2 hours','HH24:MI') as start,
    to_char(clock_timestamp() at time zone 'UTC' - interval '100 minutes','HH24:MI') as slot_end,
    to_char(clock_timestamp() at time zone 'UTC' + interval '2 hours','HH24:MI') as finish,
    ((clock_timestamp() at time zone 'UTC') - interval '2 hours')::date::text as event_day`);
  const input = await timeEvent({day:`date '${clock.event_day}'`,start:clock.start,end:clock.finish});
  await assert.rejects(allocate(input({timeslot:`${clock.start}-${clock.slot_end}`,client_local_date:'2000-01-01',client_local_time:'00:00'})), /No available future slot/);
});

test('future slots remain bookable even when a client clock claims they are past', async () => {
  const input = await timeEvent({zone:'Pacific/Kiritimati',day:'current_date + 2'});
  const result = await allocate(input({client_local_date:'2999-01-01',client_local_time:'23:59'}));
  assert.ok(new Date(result.booking.slot_starts_at).getTime() > Date.now());
  assert.equal(result.booking.event_time_zone,'Pacific/Kiritimati');
});

test('configured time zone is validated and DST gaps/overlaps are not silently normalized', async () => {
  await assert.rejects(timeEvent({zone:'Not/A_Zone'}), /Invalid event time zone/);
  await assert.rejects(timeEvent({zone:'CET'}), /Invalid event time zone/);
  await assert.rejects(call('booking_slot_instant',['2030-03-31 03:30:00','Europe/Athens'],['timestamp','text']), /Nonexistent or ambiguous local slot time/);
  await assert.rejects(call('booking_slot_instant',['2030-10-27 03:30:00','Europe/Athens'],['timestamp','text']), /Nonexistent or ambiguous local slot time/);
  const instant = await call('booking_slot_instant',['2030-07-01 10:00:00','Europe/Athens'],['timestamp','text']);
  assert.equal(new Date(instant).toISOString(),'2030-07-01T07:00:00.000Z');
});

test('overnight events advance after-midnight slots to the next venue date', async () => {
  const input = await timeEvent({zone:'Europe/Athens',start:'23:00',end:'02:00'});
  const result = await allocate(input({timeslot:'00:20-00:40'}));
  const {rows:[expected]} = await db.query(`select ((event_date + 1 + time '00:20') at time zone time_zone) as instant from timeslot_events where id=$1`,[result.booking.event_id]);
  assert.equal(new Date(result.booking.slot_starts_at).getTime(),new Date(expected.instant).getTime());
});

test('walk-in picks a future instant and ignores client-supplied date/time authority', async () => {
  const {rows:[clock]} = await db.query(`select
    to_char(clock_timestamp() at time zone 'UTC' - interval '2 hours','HH24:MI') as start,
    to_char(clock_timestamp() at time zone 'UTC' + interval '2 hours','HH24:MI') as finish,
    ((clock_timestamp() at time zone 'UTC') - interval '2 hours')::date::text as day`);
  const input = await timeEvent({day:`date '${clock.day}'`,start:clock.start,end:clock.finish,mode:'waitlist'});
  const result = await allocate(input({timeslot:undefined,waitlist:true,client_local_date:'2000-01-01',client_local_time:'00:00'}));
  assert.ok(new Date(result.booking.slot_starts_at).getTime() > Date.now());
  assert.notEqual(result.booking.timeslot.split('-')[0],clock.start);
});

test('checkout cannot be opened for a slot sooner than its fixed 35-minute payment window', async () => {
  const {rows:[clock]} = await db.query(`select
    to_char(clock_timestamp() at time zone 'UTC' + interval '10 minutes','HH24:MI') as start,
    to_char(clock_timestamp() at time zone 'UTC' + interval '30 minutes','HH24:MI') as slot_end,
    to_char(clock_timestamp() at time zone 'UTC' + interval '90 minutes','HH24:MI') as finish,
    ((clock_timestamp() at time zone 'UTC') + interval '10 minutes')::date::text as day`);
  const input = await timeEvent({day:`date '${clock.day}'`,start:clock.start,end:clock.finish,prepay:true});
  await assert.rejects(allocate(input({mode:'payment',timeslot:`${clock.start}-${clock.slot_end}`})), /No available future slot/);
});

test('pending checkout replay/binding fails after its stored slot instant has passed', async () => {
  const input = await timeEvent({prepay:true});
  const result = await allocate(input({mode:'payment',idempotency_key:'late-replay'}));
  await db.query("update customer_bookings set slot_starts_at=clock_timestamp()-interval '1 minute' where id=$1",[result.booking.booking_id]);
  await assert.rejects(allocate(input({mode:'payment',idempotency_key:'late-replay'})), /Booking attempt expired/);
  await assert.rejects(call('bind_booking_checkout',[result.booking.booking_id,'cs_too_late'],['uuid','text']), /Payment attempt expired/);
});

test('availability RPC fails closed for missing zones, expired events, and wrong tenant', async () => {
  for (const config of [{zone:null},{day:'current_date - 2'}]) {
    const input = await timeEvent(config);
    const {rows} = await db.query('select * from booking_event_slot_times($1::uuid,$2::uuid)',[input().event_id,org]);
    assert.ok(rows.length > 0);
    assert.ok(rows.every((r) => !r.bookable));
    await assert.rejects(db.query('select * from booking_event_slot_times($1::uuid,$2::uuid)',[input().event_id,otherOrg]), /Invalid event selection/);
  }
});

test('availability and allocation agree on future-only eligibility and paid cutoff', async () => {
  const {rows:[clock]} = await db.query(`select
    to_char(clock_timestamp() at time zone 'UTC' + interval '10 minutes','HH24:MI') as start,
    to_char(clock_timestamp() at time zone 'UTC' + interval '90 minutes','HH24:MI') as finish,
    ((clock_timestamp() at time zone 'UTC') + interval '10 minutes')::date::text as day`);
  for (const prepay of [false,true]) {
    const input = await timeEvent({day:`date '${clock.day}'`,start:clock.start,end:clock.finish,prepay});
    const {rows} = await db.query('select * from booking_event_slot_times($1::uuid,$2::uuid)',[input().event_id,org]);
    assert.equal(rows[0].bookable,!prepay);
    const future = rows.find((r) => r.bookable);
    assert.ok(future);
    const result = await allocate(input({timeslot:future.timeslot,mode:prepay ? 'payment' : 'free'}));
    assert.equal(new Date(result.booking.slot_starts_at).getTime(),new Date(future.slot_starts_at).getTime());
  }
});

test('numeric booking codes are six-character strings and globally unique', async (t) => {
  const input = await timeEvent();
  const codes = [];
  for (let i = 0; i < 8; i++) {
    const minute = 10 * 60 + i * 20;
    const label = (m) => `${String(Math.floor(m/60)).padStart(2,'0')}:${String(m%60).padStart(2,'0')}`;
    const result = await allocate(input({timeslot:`${label(minute)}-${label(minute+20)}`,guest_email:`code${i}@example.test`}));
    assert.equal(typeof result.booking.booking_code,'string');
    assert.match(result.booking.booking_code,/^[0-9]{6}$/);
    codes.push(result.booking.booking_code);
  }
  assert.equal(new Set(codes).size,codes.length);
  const {rows:[counts]} = await db.query('select count(*)::integer as total,count(distinct booking_code)::integer as unique_codes from customer_bookings');
  assert.equal(counts.total,counts.unique_codes);
  t.diagnostic(`Actual SQL-generated booking_code sample: ${JSON.stringify(codes[0])}`);
});

async function withForcedCodeDraw(bodySql, run) {
  // Override only in this isolated PostgreSQL fixture. There is no request/GUC
  // override in production. Sequence increments survive statement rollback and
  // let us prove the exact bounded attempt count on an exhausted draw stream.
  const {rows:[original]} = await db.query("select pg_get_functiondef('public.draw_booking_code()'::regprocedure) as definition");
  await db.exec(`reset role; create sequence public.test_code_draws;
    grant usage,select on sequence public.test_code_draws to service_role;
    create or replace function public.draw_booking_code() returns text language plpgsql volatile security invoker
    set search_path = public, pg_temp as $$ begin ${bodySql} end; $$;
    set role service_role;`);
  try { await run(); }
  finally { await db.exec(`reset role; ${original.definition}; drop sequence public.test_code_draws; set role service_role;`); }
}

async function unusedCode(from, to) {
  const {rows:[row]} = await db.query(`select lpad(n::text,6,'0') as code from generate_series($1::integer,$2::integer) n
    where not exists(select 1 from customer_bookings where booking_code=lpad(n::text,6,'0')) order by n limit 1`,[from,to]);
  assert.ok(row,'Test needs an unused code');
  return row.code;
}

test('collisions with another tenant legacy code retry against the real unique index and preserve leading zeros', async () => {
  const legacyCode = await unusedCode(100000,199999);
  await db.query(`insert into customer_bookings(organization_id,event_id,experience_id,booking_code,guest_name,guest_email,timeslot,status)
    values($1,$2,$3,$4,'Legacy Guest','legacy@example.test','10:00-10:20','cancelled')`,[otherOrg,foreignEvent,foreignExp,legacyCode]);
  const nextCode = await unusedCode(0,99);
  const input = await timeEvent();
  await withForcedCodeDraw(`if nextval('public.test_code_draws') <= 3 then return '${legacyCode}'; end if; return '${nextCode}';`,async () => {
    const result = await allocate(input({idempotency_key:'forced-code-collision'}));
    assert.equal(result.booking.booking_code,nextCode);
    assert.match(result.booking.booking_code,/^0000[0-9]{2}$/);
    assert.equal((await db.query("select currval('public.test_code_draws')::integer as n")).rows[0].n,4);
    const replay = await allocate(input({idempotency_key:'forced-code-collision'}));
    assert.equal(replay.booking.booking_code,nextCode);
    assert.equal((await db.query("select currval('public.test_code_draws')::integer as n")).rows[0].n,4);
    const {rows:[legacy]} = await db.query('select organization_id,status from customer_bookings where booking_code=$1',[legacyCode]);
    assert.equal(legacy.organization_id,otherOrg);
    assert.equal(legacy.status,'cancelled');
  });
});

test('collision/rejection exhaustion stops at 64 draws and rolls back all booking work', async () => {
  const occupied = (await db.query('select booking_code from customer_bookings order by id limit 1')).rows[0].booking_code;
  const input = await timeEvent({prepay:true});
  const counts = async () => {
    const result = {};
    for (const table of ['customer_bookings','timeslot_reservations','timeslot_assignments','booking_request_keys','booking_payment_intents']) {
      result[table] = (await db.query(`select count(*)::integer as n from ${table}`)).rows[0].n;
    }
    return result;
  };
  const beforeCounts = await counts();
  await withForcedCodeDraw(`if nextval('public.test_code_draws') % 2 = 0 then return null; end if; return '${occupied}';`,async () => {
    await assert.rejects(allocate(input({mode:'payment',idempotency_key:'exhausted-codes'})),(error) => {
      assert.equal(error.code,'54000');
      assert.match(error.message,/after 64 draws/);
      return true;
    });
    assert.equal((await db.query("select currval('public.test_code_draws')::integer as n")).rows[0].n,64);
    assert.deepEqual(await counts(),beforeCounts);
  });
  // The failed attempt consumed neither its idempotency key nor its seat.
  const retry = await allocate(input({mode:'payment',idempotency_key:'exhausted-codes'}));
  assert.match(retry.booking.booking_code,/^[0-9]{6}$/);
});

test('booking-code collision retry does not swallow unrelated primary-key violations', async () => {
  const existing = (await db.query('select id from customer_bookings order by id limit 1')).rows[0].id;
  const input = await timeEvent();
  await db.exec(`reset role; create function public.test_force_booking_id() returns trigger language plpgsql as $$ begin
    if new.guest_name='Primary-key regression' then new.id:='${existing}'; end if; return new; end; $$;
    create trigger test_force_booking_id before insert on customer_bookings for each row execute function public.test_force_booking_id(); set role service_role;`);
  try {
    await assert.rejects(allocate(input({guest_name:'Primary-key regression'})),/customer_bookings_pkey/);
    assert.equal((await db.query("select count(*)::integer as n from timeslot_reservations where guest_name='Primary-key regression'")).rows[0].n,0);
  } finally {
    await db.exec('reset role; drop trigger test_force_booking_id on customer_bookings; drop function public.test_force_booking_id(); set role service_role;');
  }
});
