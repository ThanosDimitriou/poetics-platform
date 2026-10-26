import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  assertReadOnlyStatement, checkConfigVerifyJwt, checkEdgeFunctions, checkMigrations, checkReconciliationSqlStatic,
  createNativeEngine, createSocketDir, detectNativePostgres, detectPglite, dirtyFixtureSql, executeReconciliationSql, expectedMigrations,
  liveSessionPreamble, parseArgs, parseFunctionSettings, parseReconciliationSql, psqlSession, redactDatabaseUrl,
  repoRoot, requiredEdgeFunctions, requiredReconciliationChecks, runAudit, splitDatabasePassword, UNIX_SOCKET_DIR_MAX_BYTES,
} from './production_rollout_audit.mjs';

const script = resolve('scripts/production_rollout_audit.mjs');
const scratch = process.env.TMPDIR?.includes('opencode') ? process.env.TMPDIR : tmpdir();

function tempDir(t, prefix) {
  mkdirSync(scratch, { recursive: true });
  const dir = mkdtempSync(join(scratch, prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// A minimal repository layout that satisfies every static check, so each test
// can break exactly one thing.
function fixtureRoot(t) {
  const root = tempDir(t, 'poetics-rollout-audit-fixture-');
  mkdirSync(join(root, 'supabase', 'migrations'), { recursive: true });
  mkdirSync(join(root, 'supabase', 'tests'), { recursive: true });
  for (const name of expectedMigrations) writeFileSync(join(root, 'supabase', 'migrations', name), 'select 1;\n');
  for (const name of requiredEdgeFunctions) {
    mkdirSync(join(root, 'supabase', 'functions', name), { recursive: true });
    writeFileSync(join(root, 'supabase', 'functions', name, 'index.ts'), 'export default null;\n');
  }
  writeFileSync(join(root, 'supabase', 'config.toml'), readFileSync(join(repoRoot, 'supabase', 'config.toml')));
  writeFileSync(join(root, 'supabase', 'tests', 'reconciliation-audit.sql'),
    readFileSync(join(repoRoot, 'supabase', 'tests', 'reconciliation-audit.sql')));
  return root;
}

function runCli(args, env = {}) {
  return spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', env: { ...process.env, POSTGRES_AUDIT_URL: '', ...env } });
}

test('argument parsing: hermetic default, live via flag or env, conflicts rejected', () => {
  assert.equal(parseArgs([], {}).mode, 'hermetic');
  assert.equal(parseArgs(['--hermetic'], {}).output, 'artifacts/rollout-audit.json');
  const live = parseArgs(['--db-url', 'postgresql://audit:secret@127.0.0.1:5432/staging', '--output', 'x.json'], {});
  assert.deepEqual([live.mode, live.output], ['live', 'x.json']);
  assert.equal(parseArgs([], { POSTGRES_AUDIT_URL: 'postgres://u@h/db' }).mode, 'live');
  assert.equal(parseArgs(['--hermetic'], { POSTGRES_AUDIT_URL: 'postgres://u@h/db' }).mode, 'hermetic');
  assert.throws(() => parseArgs(['--hermetic', '--db-url', 'postgres://u@h/db'], {}), /mutually exclusive/);
  assert.throws(() => parseArgs(['--db-url', 'mysql://u@h/db'], {}), /postgres/);
  assert.throws(() => parseArgs(['--engine', 'sqlite'], {}), /--engine/);
  assert.throws(() => parseArgs(['--bogus'], {}), /Unknown argument/);
  assert.equal(redactDatabaseUrl('postgresql://audit:secret@db.example.test:6543/postgres'), 'postgresql://audit@db.example.test:6543/postgres');
});

test('read-only guard accepts single SELECT statements and rejects anything that could write', () => {
  assert.equal(assertReadOnlyStatement("-- note\nselect 1 as status; "), 'select 1 as status');
  assert.ok(assertReadOnlyStatement("with x as (select 'set' as literal) select * from x where literal <> 'drop'"));
  assert.throws(() => assertReadOnlyStatement('insert into pods(name) values (1)'), /only SELECT/);
  assert.throws(() => assertReadOnlyStatement('select 1; drop table pods'), /multiple statements/);
  assert.throws(() => assertReadOnlyStatement('select * from pods for update'), /row locking/);
  assert.throws(() => assertReadOnlyStatement('select * into scratch from pods'), /forbidden keyword "into"/);
  assert.throws(() => assertReadOnlyStatement('select set_config(1,2,3) /* x */ from (delete from pods returning 1) d'), /forbidden keyword "delete"/);
  assert.throws(() => assertReadOnlyStatement('   '), /empty/);
});

test('reconciliation SQL parser extracts named checks and their @requires declarations', () => {
  const { checks } = parseReconciliationSql(readFileSync(join(repoRoot, 'supabase', 'tests', 'reconciliation-audit.sql'), 'utf8'));
  assert.deepEqual(checks.map((c) => c.name), requiredReconciliationChecks);
  const byName = Object.fromEntries(checks.map((c) => [c.name, c]));
  assert.ok(byName.cross_tenant_fk_anomalies.requires.includes('public.setup_requests'));
  assert.deepEqual(byName.missing_venue_timezones.requires, ['public.timeslot_events.time_zone']);
  assert.deepEqual(byName.inflight_payment_intents.requires, ['public.booking_payment_intents']);
  for (const check of checks) assert.match(check.sql, /^(with|select)\b/);
});

test('migration check passes on the repository and reports count, order and conflict markers', async (t) => {
  const real = await checkMigrations(repoRoot);
  assert.equal(real.status, 'pass', JSON.stringify(real.failures));
  assert.equal(real.details.count, expectedMigrations.length);
  assert.deepEqual(real.details.files, expectedMigrations);

  const root = fixtureRoot(t);
  writeFileSync(join(root, 'supabase', 'migrations', '000002_rls_policies.sql'), 'select 1;\n<<<<<<< HEAD\nselect 2;\n=======\nselect 3;\n>>>>>>> other\n');
  writeFileSync(join(root, 'supabase', 'migrations', '20261101000000_unreviewed.sql'), 'select 1;\n');
  rmSync(join(root, 'supabase', 'migrations', '000016_fix_vault_rpc.sql'));
  const broken = await checkMigrations(root);
  assert.equal(broken.status, 'fail');
  assert.ok(broken.failures.some((f) => /Conflict marker in 000002_rls_policies.sql at line 2/.test(f)), broken.failures.join('\n'));
  assert.ok(broken.failures.some((f) => /Unreviewed migration.*20261101000000_unreviewed.sql/.test(f)));
  assert.ok(broken.failures.some((f) => /Missing migration: 000016_fix_vault_rpc.sql/.test(f)));
  assert.deepEqual(broken.details.conflict_markers, ['000002_rls_policies.sql:2']);
});

test('migration check rejects duplicate prefixes that break lexical application order', async (t) => {
  const root = fixtureRoot(t);
  writeFileSync(join(root, 'supabase', 'migrations', '000005_duplicate_prefix.sql'), 'select 1;\n');
  const broken = await checkMigrations(root);
  assert.ok(broken.failures.some((f) => /not strictly increasing: 000005_duplicate_prefix.sql -> 000005_storage.sql/.test(f)), broken.failures.join('\n'));
});

test('Edge Function inventory requires every function with an index.ts entry point', async (t) => {
  const real = await checkEdgeFunctions(repoRoot);
  assert.equal(real.status, 'pass', JSON.stringify(real.failures));
  assert.equal(real.details.present.length, 20);
  assert.deepEqual(real.details.additional, ['handle-email-suppression', 'process-email-queue']);

  const root = fixtureRoot(t);
  rmSync(join(root, 'supabase', 'functions', 'stripe-webhook', 'index.ts'));
  rmSync(join(root, 'supabase', 'functions', 'pair-device'), { recursive: true });
  mkdirSync(join(root, 'supabase', 'functions', 'experimental'));
  mkdirSync(join(root, 'supabase', 'functions', '_shared'));
  const broken = await checkEdgeFunctions(root);
  assert.deepEqual(broken.failures.sort(), [
    'Additional Edge Function has no index.ts entry point: experimental',
    'Edge Function has no index.ts entry point: stripe-webhook',
    'Missing Edge Function directory: pair-device',
  ]);
});

test('config.toml check enforces verify_jwt for device-token, webhook and cron functions', async (t) => {
  const real = await checkConfigVerifyJwt(repoRoot);
  assert.equal(real.status, 'pass', JSON.stringify(real.failures));
  assert.deepEqual(real.details.observed, {
    'pair-device': false, 'device-heartbeat': false, 'device-ack-command': false, 'stripe-webhook': false, 'device-presence-sweep': true,
  });

  const parsed = parseFunctionSettings('[db]\nport = 1\n[functions.a]\nverify_jwt = false # comment\n[functions."b-c"]\nverify_jwt = true\n');
  assert.deepEqual(parsed, { a: { verify_jwt: false }, 'b-c': { verify_jwt: true } });

  const root = fixtureRoot(t);
  const toml = readFileSync(join(root, 'supabase', 'config.toml'), 'utf8')
    .replace('[functions.pair-device]\nverify_jwt = false', '[functions.pair-device]\nverify_jwt = true')
    .replace(/# Stripe[^\n]*\n\[functions.stripe-webhook\]\nverify_jwt = false\n/, '');
  writeFileSync(join(root, 'supabase', 'config.toml'), toml);
  const broken = await checkConfigVerifyJwt(root);
  assert.deepEqual(broken.failures, [
    'config.toml [functions.pair-device] verify_jwt = true, expected false',
    'config.toml has no [functions.stripe-webhook] verify_jwt setting (expected false)',
  ]);
});

test('reconciliation SQL static check requires all three gates as read-only statements', async (t) => {
  const real = await checkReconciliationSqlStatic(repoRoot);
  assert.equal(real.status, 'pass', JSON.stringify(real.failures));
  assert.deepEqual(real.details.checks.map((c) => c.name), requiredReconciliationChecks);

  const root = fixtureRoot(t);
  const file = join(root, 'supabase', 'tests', 'reconciliation-audit.sql');
  const source = readFileSync(file, 'utf8').split('-- @check inflight_payment_intents')[0];
  writeFileSync(file, `${source}\n-- @check missing_venue_timezones\ndelete from public.timeslot_events;\n`);
  const broken = await checkReconciliationSqlStatic(root);
  assert.ok(broken.failures.includes('Reconciliation check not defined: inflight_payment_intents'), broken.failures.join('\n'));
  assert.ok(broken.failures.includes('Duplicate reconciliation check: missing_venue_timezones'));
  assert.ok(broken.failures.includes('missing_venue_timezones: only SELECT/WITH statements are allowed'));

  rmSync(file);
  const missing = await checkReconciliationSqlStatic(root);
  assert.ok(missing.failures.includes('Missing supabase/tests/reconciliation-audit.sql'));
});

test('reconciliation SQL executes against PGlite: clean seed is empty, dirty fixture is detected, rollback restores', { skip: detectPglite(repoRoot).available ? false : 'PGlite not installed' }, async () => {
  const outcome = await executeReconciliationSql({ root: repoRoot, enginePreference: 'pglite' });
  assert.equal(outcome.status, 'pass', JSON.stringify(outcome.failures));
  assert.equal(outcome.details.engine, 'pglite');
  assert.equal(outcome.details.migrations_applied, 26);
  assert.deepEqual(outcome.details.clean_counts, { cross_tenant_fk_anomalies: 0, missing_venue_timezones: 0, inflight_payment_intents: 0 });
  assert.deepEqual(outcome.details.dirty_counts, { cross_tenant_fk_anomalies: 4, missing_venue_timezones: 2, inflight_payment_intents: 2 });
  assert.deepEqual(outcome.details.after_rollback_counts, outcome.details.clean_counts);
});

const native = detectNativePostgres();
const nativeSkip = native.available ? false : `native PostgreSQL 16 unavailable: ${native.reason}`;

// The socket directory must stay short regardless of TMPDIR (macOS sun_path is
// 104 bytes; /private/var/folders/.../T/opencode/... alone can exceed it).
const longTmpdir = join(scratch, 'very_long_subdir_for_socket_limit_test', 'a'.repeat(40), 'b'.repeat(40));

function withLongTmpdir(t) {
  const previous = process.env.TMPDIR;
  mkdirSync(longTmpdir, { recursive: true });
  process.env.TMPDIR = longTmpdir;
  t.after(() => {
    if (previous === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previous;
    rmSync(join(scratch, 'very_long_subdir_for_socket_limit_test'), { recursive: true, force: true });
  });
  assert.ok(Buffer.byteLength(join(tmpdir(), 'poetics_rollout_audit_XXXXXX', '.s.PGSQL.65535')) > 103, 'fixture TMPDIR must exceed the socket limit');
}

test('socket directory stays under the Unix socket path limit even with a long TMPDIR', async (t) => {
  withLongTmpdir(t);
  const dir = await createSocketDir();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.ok(existsSync(dir));
  assert.ok(!dir.startsWith(longTmpdir), `socket dir must not live in TMPDIR: ${dir}`);
  assert.ok(Buffer.byteLength(dir) <= UNIX_SOCKET_DIR_MAX_BYTES, `${dir} is ${Buffer.byteLength(dir)} bytes`);
  assert.ok(Buffer.byteLength(join(dir, '.s.PGSQL.65535')) <= 103);
});

test('native cluster boots with a long TMPDIR and its socket lives in the short socket dir', { skip: nativeSkip }, async (t) => {
  withLongTmpdir(t);
  const engine = await createNativeEngine(repoRoot);
  const { socketDir } = engine;
  assert.ok(Buffer.byteLength(socketDir) <= UNIX_SOCKET_DIR_MAX_BYTES, socketDir);
  assert.ok(readdirSync(socketDir).some((name) => name.startsWith('.s.PGSQL.')), `no socket in ${socketDir}`);
  const rows = await engine.run({ queries: { v: 'select 1 as one' } });
  assert.equal(rows.v[0].one, 1);
  await engine.close();
  assert.ok(!existsSync(socketDir), 'socket dir must be removed on teardown');
});

test('psql receives the password via PGPASSWORD, never on its command line', async (t) => {
  assert.deepEqual(splitDatabasePassword('postgresql://audit:s3cr%40t@db.example.test:6543/postgres?sslmode=require'), {
    url: 'postgresql://audit@db.example.test:6543/postgres?sslmode=require', env: { PGPASSWORD: 's3cr@t' },
  });
  assert.deepEqual(splitDatabasePassword('postgresql://audit@db.example.test/postgres'), { url: 'postgresql://audit@db.example.test/postgres', env: {} });

  // A stand-in psql that records argv + env and answers the wrapped query.
  const dir = tempDir(t, 'poetics-rollout-audit-psql-');
  const capture = join(dir, 'capture.json');
  const fakePsql = join(dir, 'psql');
  writeFileSync(fakePsql, [
    '#!/usr/bin/env node',
    'const fs = require("node:fs");',
    `fs.writeFileSync(${JSON.stringify(capture)}, JSON.stringify({ argv: process.argv.slice(2), pgpassword: process.env.PGPASSWORD ?? null, stdin: fs.readFileSync(0, "utf8") }));`,
    'process.stdout.write(JSON.stringify({ check: "probe", rows: [{ ok: true }] }) + "\\n");',
  ].join('\n'));
  chmodSync(fakePsql, 0o755);

  const secret = 'hunter2-Very$ecret';
  const out = await psqlSession(fakePsql, `postgresql://audit:${encodeURIComponent(secret)}@127.0.0.1:5432/staging`, { pre: liveSessionPreamble, queries: { probe: 'select 1' }, post: ['rollback'] });
  assert.deepEqual(out.probe, [{ ok: true }]);
  const recorded = JSON.parse(readFileSync(capture, 'utf8'));
  assert.equal(recorded.pgpassword, secret);
  assert.equal(recorded.argv[0], 'postgresql://audit@127.0.0.1:5432/staging');
  assert.ok(recorded.argv.every((arg) => !arg.includes(secret) && !arg.includes(encodeURIComponent(secret))), JSON.stringify(recorded.argv));
  assert.ok(!recorded.stdin.includes(secret));
});

test('reconciliation SQL executes against a throwaway native PostgreSQL 16 cluster', { skip: nativeSkip }, async () => {
  const outcome = await executeReconciliationSql({ root: repoRoot, enginePreference: 'native' });
  assert.equal(outcome.status, 'pass', JSON.stringify(outcome.failures));
  assert.equal(outcome.details.engine, 'native');
  assert.match(outcome.details.version, /PostgreSQL 1[6-9]/);
  assert.deepEqual(outcome.details.dirty_counts, { cross_tenant_fk_anomalies: 4, missing_venue_timezones: 2, inflight_payment_intents: 2 });
  assert.deepEqual(outcome.details.after_rollback_counts, { cross_tenant_fk_anomalies: 0, missing_venue_timezones: 0, inflight_payment_intents: 0 });
});

test('--db-url inspection is read-only, reports clean and dirty targets, and the guard blocks writes', { skip: nativeSkip }, async (t) => {
  const engine = await createNativeEngine(repoRoot);
  t.after(() => engine.close());
  const output = join(tempDir(t, 'poetics-rollout-audit-live-'), 'live.json');

  const clean = runCli(['--db-url', engine.url, '--engine', 'none', '--output', output]);
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  const cleanReport = JSON.parse(readFileSync(output, 'utf8'));
  assert.equal(cleanReport.mode, 'live');
  assert.equal(cleanReport.live.server.transaction_read_only, 'on');
  assert.equal(cleanReport.live.server.default_transaction_read_only, 'on');
  assert.equal(cleanReport.live.target, engine.url);
  for (const name of requiredReconciliationChecks) {
    const check = cleanReport.checks.find((c) => c.id === `live_${name}`);
    assert.equal(check.status, 'pass', JSON.stringify(check));
    assert.equal(check.details.anomaly_count, 0);
  }
  assert.equal(cleanReport.checks.find((c) => c.id === 'reconciliation_sql_execution').status, 'skip');

  // The same preamble the live runner uses must make the server refuse writes.
  await assert.rejects(
    psqlSession(engine.psql, engine.url, { pre: [...liveSessionPreamble, "insert into public.organizations(id, name, slug) values (gen_random_uuid(), 'x', 'x')"], post: ['rollback'] }),
    /read-only transaction/);

  await engine.run({ pre: ['begin', dirtyFixtureSql], post: ['commit'] });
  const dirty = runCli(['--db-url', engine.url, '--engine', 'none', '--output', output]);
  assert.equal(dirty.status, 1, dirty.stdout + dirty.stderr);
  const dirtyReport = JSON.parse(readFileSync(output, 'utf8'));
  assert.equal(dirtyReport.status, 'fail');
  const fk = dirtyReport.checks.find((c) => c.id === 'live_cross_tenant_fk_anomalies');
  assert.equal(fk.details.anomaly_count, 4);
  assert.ok(fk.details.sample.some((row) => row.reason === 'parent_organization_mismatch'));
  assert.equal(dirtyReport.checks.find((c) => c.id === 'live_inflight_payment_intents').details.anomaly_count, 2);
  assert.ok(dirtyReport.checks.find((c) => c.id === 'live_missing_venue_timezones').details.sample.every((row) => !('guest_email' in row)));
});

test('--db-url skips gates whose relations the October migrations have not created yet', { skip: nativeSkip }, async (t) => {
  const engine = await createNativeEngine(repoRoot);
  t.after(() => engine.close());
  await engine.run({ pre: ['drop table public.booking_payment_intents cascade', 'alter table public.timeslot_events drop column time_zone cascade'] });
  const { report } = await runAudit({ root: repoRoot, mode: 'live', dbUrl: engine.url, enginePreference: 'none', output: join(tempDir(t, 'poetics-rollout-audit-skip-'), 'r.json') });
  assert.equal(report.status, 'pass');
  assert.equal(report.checks.find((c) => c.id === 'live_cross_tenant_fk_anomalies').status, 'pass');
  const payments = report.checks.find((c) => c.id === 'live_inflight_payment_intents');
  assert.equal(payments.status, 'skip');
  assert.match(payments.details.reason, /public\.booking_payment_intents/);
  assert.equal(report.checks.find((c) => c.id === 'live_missing_venue_timezones').status, 'skip');
});

test('hermetic CLI run writes a passing structured report and exits 0', async (t) => {
  const output = join(tempDir(t, 'poetics-rollout-audit-cli-'), 'nested', 'rollout-audit.json');
  const run = runCli(['--hermetic', '--output', output]);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  assert.match(run.stdout, /RESULT: PASS/);
  assert.ok(existsSync(output));
  const report = JSON.parse(readFileSync(output, 'utf8'));
  assert.equal(report.tool, 'production_rollout_audit');
  assert.equal(report.mode, 'hermetic');
  assert.equal(report.status, 'pass');
  assert.equal(report.live, null);
  assert.deepEqual(report.checks.map((c) => c.id), [
    'migrations_inventory', 'edge_functions_inventory', 'config_verify_jwt', 'reconciliation_sql_static', 'reconciliation_sql_execution',
  ]);
  assert.equal(report.summary.failed, 0);
  assert.equal(report.inventory.migrations_expected, expectedMigrations.length);
  assert.equal(report.inventory.edge_functions_required, 20);
  const execution = report.checks.find((c) => c.id === 'reconciliation_sql_execution');
  if (detectPglite(repoRoot).available || native.available) assert.equal(execution.status, 'pass', JSON.stringify(execution));
  else assert.equal(execution.status, 'skip');
});

test('hermetic CLI run fails with exit 1 against a broken repository and exit 2 on usage errors', async (t) => {
  const root = fixtureRoot(t);
  rmSync(join(root, 'supabase', 'functions', 'book-slot'), { recursive: true });
  const output = join(root, 'report.json');
  const run = runCli(['--hermetic', '--root', root, '--engine', 'none', '--output', output]);
  assert.equal(run.status, 1, run.stdout + run.stderr);
  const report = JSON.parse(readFileSync(output, 'utf8'));
  assert.equal(report.status, 'fail');
  assert.equal(report.checks.find((c) => c.id === 'edge_functions_inventory').status, 'fail');
  assert.equal(report.checks.find((c) => c.id === 'reconciliation_sql_execution').status, 'skip');
  assert.equal(runCli(['--nope']).status, 2);
  assert.equal(runCli(['--hermetic', '--db-url', 'postgres://u@h/db']).status, 2);
});
