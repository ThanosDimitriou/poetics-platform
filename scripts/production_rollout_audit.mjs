#!/usr/bin/env node
// Pre-deployment rollout audit for the October 2026 Supabase migrations.
//
//   node scripts/production_rollout_audit.mjs [--hermetic] [--output artifacts/rollout-audit.json]
//   node scripts/production_rollout_audit.mjs --db-url "$POSTGRES_AUDIT_URL" [--output <path>]
//
// Static pre-flight checks (always): migration inventory/order/conflict markers,
// Edge Function entry points, config.toml verify_jwt policy, and the read-only
// reconciliation SQL. Hermetic mode additionally executes the reconciliation SQL
// against an embedded PostgreSQL (PGlite from supabase/tests/node_modules, or a
// throwaway native PostgreSQL 16 cluster) with a clean seed and a dirty fixture
// that is rolled back. --db-url inspects a live staging/production database but
// only ever sends SELECT statements inside a read-only transaction (AGENTS.md
// Rule 2: production is never mutated).
import { spawn, spawnSync } from 'node:child_process';
import { accessSync, constants as fsConstants, existsSync, rmSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { platform, tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const defaultOutput = 'artifacts/rollout-audit.json';
export const reconciliationSqlPath = 'supabase/tests/reconciliation-audit.sql';

// Fail closed, like supabase/tests/schema-harness.mjs: an unknown migration file
// must be reviewed (it could be another production data import) before the audit
// accepts it. Lexical order is the order the Supabase CLI applies them in.
export const expectedMigrations = [
  '000001_core_schema.sql', '000002_rls_policies.sql', '000003_device_tables.sql',
  '000004_realtime_private_channel.sql', '000005_storage.sql', '000006_cron_sweeps.sql',
  '000007_dashboard_owned_ops.sql', '000008_dashboard_parity_tables.sql',
  '000009_pod_device_command_timestamps.sql', '000010_pod_device_command_requested_by_text.sql',
  '000011_timeslot_labels_text.sql', '000012_platform_owner_virtual_org_access.sql',
  '000013_email_infra_resend.sql', '000014_cron_vault.sql', '000015_vault_rpc.sql', '000016_fix_vault_rpc.sql',
  '20260618165348_import_poetics_org_data.sql',
  '20260618170310_add_beyond_expo_event_pods.sql',
  '20260618171820_restore_day2_beyond_expo.sql',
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
];

// Historical production record imports are never executed, even in memory.
export const productionDataMigrations = [
  '20260618165348_import_poetics_org_data.sql',
  '20260618170310_add_beyond_expo_event_pods.sql',
  '20260618171820_restore_day2_beyond_expo.sql',
];

export const requiredEdgeFunctions = [
  'pair-device', 'device-heartbeat', 'device-ack-command', 'device-presence-sweep', 'mint-file-url',
  'claim-invitation', 'submit-access-request', 'accept-invite', 'approve-access-request',
  'reject-access-request', 'platform-delete-org', 'get-availability', 'book-slot',
  'create-checkout-session', 'verify-checkout-session', 'checkin-booking', 'handle-email-unsubscribe',
  'send-transactional-email', 'send-booking-confirmation', 'stripe-webhook',
];

// Device handlers authenticate pairing codes / hashed device tokens and Stripe
// authenticates its raw-body signature, so the gateway must not demand a user
// JWT. The presence sweep is the exception: internal cron presents the project
// service-role JWT, the gateway verifies it, and the handler re-checks the key.
export const requiredVerifyJwt = {
  'pair-device': false,
  'device-heartbeat': false,
  'device-ack-command': false,
  'stripe-webhook': false,
  'device-presence-sweep': true,
};

export const requiredReconciliationChecks = [
  'cross_tenant_fk_anomalies', 'missing_venue_timezones', 'inflight_payment_intents',
];

const conflictMarker = /^(<{7} |>{7} |={7}$)/m;
const migrationName = /^(\d{6}|\d{14})_[a-z0-9_]+\.sql$/;
const identifier = /^[a-z_][a-z0-9_]*$/;
const qualifiedName = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*(\.[a-z_][a-z0-9_]*)?$/;

// ---------------------------------------------------------------------------
// Read-only guard
// ---------------------------------------------------------------------------

const forbiddenWords = /\b(insert|update|delete|merge|truncate|drop|alter|create|grant|revoke|copy|call|do|vacuum|analyze|cluster|reindex|lock|refresh|set|reset|begin|start|commit|rollback|savepoint|release|prepare|execute|deallocate|declare|fetch|move|close|notify|listen|unlisten|into|import|security|comment|discard|load|checkpoint)\b/i;
const forbiddenLocking = /\bfor\s+(update|share|no\s+key\s+update|key\s+share)\b/i;

export function stripSqlComments(sql) {
  return sql.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/--[^\n]*/g, '');
}

// Returns the single trimmed SELECT statement, or throws describing why it is
// not acceptable for execution against a live database.
export function assertReadOnlyStatement(sql, label = 'statement') {
  const text = stripSqlComments(sql).trim().replace(/;\s*$/, '');
  if (!text) throw new Error(`${label}: empty statement`);
  if (text.includes(';')) throw new Error(`${label}: multiple statements are not allowed`);
  if (!/^(select|with)\b/i.test(text)) throw new Error(`${label}: only SELECT/WITH statements are allowed`);
  const code = text.replace(/'(?:[^']|'')*'/g, "''");
  if (forbiddenLocking.test(code)) throw new Error(`${label}: row locking clauses are not allowed`);
  const word = code.match(forbiddenWords);
  if (word) throw new Error(`${label}: forbidden keyword "${word[1]}"`);
  return text;
}

// ---------------------------------------------------------------------------
// Reconciliation SQL parsing
// ---------------------------------------------------------------------------

export function parseReconciliationSql(source) {
  const parts = source.split(/^-- @check ([^\s]+)[ \t]*$/m);
  const preamble = parts[0];
  const checks = [];
  for (let i = 1; i < parts.length; i += 2) {
    const name = parts[i];
    const body = parts[i + 1] ?? '';
    const requires = [...body.matchAll(/^-- @requires ([^\s]+)[ \t]*$/gm)].map((m) => m[1]);
    checks.push({ name, requires, sql: stripSqlComments(body).trim().replace(/;\s*$/, '') });
  }
  return { preamble, checks };
}

export async function loadReconciliationChecks(root = repoRoot) {
  const source = await readFile(join(root, reconciliationSqlPath), 'utf8');
  return parseReconciliationSql(source).checks;
}

// ---------------------------------------------------------------------------
// Static pre-flight checks
// ---------------------------------------------------------------------------

function result(id, title, details = {}, failures = []) {
  return { id, title, status: failures.length ? 'fail' : 'pass', details, failures };
}

function skipped(id, title, reason, details = {}) {
  return { id, title, status: 'skip', details: { ...details, reason }, failures: [] };
}

export async function checkMigrations(root = repoRoot) {
  const dir = join(root, 'supabase', 'migrations');
  const failures = [];
  let files = [];
  try {
    files = (await readdir(dir)).filter((name) => name.endsWith('.sql'));
  } catch (error) {
    failures.push(`Cannot read ${relative(root, dir)}: ${error.message}`);
  }
  const sorted = [...files].sort();
  for (const name of expectedMigrations) if (!files.includes(name)) failures.push(`Missing migration: ${name}`);
  for (const name of sorted) {
    if (!expectedMigrations.includes(name)) failures.push(`Unreviewed migration (add to inventory after review): ${name}`);
    if (!migrationName.test(name)) failures.push(`Migration name does not follow <timestamp>_<snake_case>.sql: ${name}`);
  }
  const prefixes = sorted.map((name) => name.split('_')[0]);
  for (let i = 1; i < prefixes.length; i += 1) {
    if (prefixes[i] <= prefixes[i - 1]) failures.push(`Migration order is not strictly increasing: ${sorted[i - 1]} -> ${sorted[i]}`);
  }
  const expectedOrder = expectedMigrations.filter((name) => files.includes(name));
  if (sorted.filter((name) => expectedMigrations.includes(name)).join('\n') !== expectedOrder.join('\n')) {
    failures.push('Lexical migration order differs from the reviewed inventory order');
  }
  const conflicts = [];
  for (const name of sorted) {
    const text = await readFile(join(dir, name), 'utf8');
    const match = text.match(conflictMarker);
    if (match) {
      const line = text.slice(0, match.index).split('\n').length;
      conflicts.push(`${name}:${line}`);
      failures.push(`Conflict marker in ${name} at line ${line}`);
    }
  }
  return result('migrations_inventory', 'SQL migrations present, lexically ordered, conflict-free', {
    directory: relative(root, dir), count: sorted.length, expected_count: expectedMigrations.length,
    production_data_imports: productionDataMigrations, conflict_markers: conflicts, files: sorted,
  }, failures);
}

export async function checkEdgeFunctions(root = repoRoot) {
  const dir = join(root, 'supabase', 'functions');
  const failures = [];
  let entries = [];
  try {
    entries = (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('_')).map((e) => e.name).sort();
  } catch (error) {
    failures.push(`Cannot read ${relative(root, dir)}: ${error.message}`);
  }
  const hasEntry = (name) => existsSync(join(dir, name, 'index.ts'));
  for (const name of requiredEdgeFunctions) {
    if (!entries.includes(name)) failures.push(`Missing Edge Function directory: ${name}`);
    else if (!hasEntry(name)) failures.push(`Edge Function has no index.ts entry point: ${name}`);
  }
  const additional = entries.filter((name) => !requiredEdgeFunctions.includes(name));
  for (const name of additional) if (!hasEntry(name)) failures.push(`Additional Edge Function has no index.ts entry point: ${name}`);
  return result('edge_functions_inventory', 'Required Supabase Edge Functions exist with index.ts entry points', {
    directory: relative(root, dir), required_count: requiredEdgeFunctions.length,
    present: requiredEdgeFunctions.filter((name) => entries.includes(name) && hasEntry(name)), additional,
  }, failures);
}

// Minimal TOML reader: top-level and [section] tables with scalar values only,
// which is all supabase/config.toml uses for function settings.
export function parseFunctionSettings(toml) {
  const sections = {};
  let current = null;
  for (const rawLine of toml.split('\n')) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const section = line.match(/^\[([^\]]+)\]$/);
    if (section) { current = section[1].trim(); sections[current] ??= {}; continue; }
    const pair = line.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.+)$/);
    if (!pair || current === null) continue;
    let value = pair[2].trim();
    if (value === 'true' || value === 'false') value = value === 'true';
    else if (/^-?\d+$/.test(value)) value = Number(value);
    else if (/^".*"$/.test(value)) value = value.slice(1, -1);
    sections[current][pair[1]] = value;
  }
  const functions = {};
  for (const [name, values] of Object.entries(sections)) {
    const match = name.match(/^functions\.(.+)$/);
    if (match) functions[match[1].replace(/^"|"$/g, '')] = values;
  }
  return functions;
}

export async function checkConfigVerifyJwt(root = repoRoot) {
  const file = join(root, 'supabase', 'config.toml');
  const failures = [];
  let functions = {};
  try {
    functions = parseFunctionSettings(await readFile(file, 'utf8'));
  } catch (error) {
    failures.push(`Cannot read ${relative(root, file)}: ${error.message}`);
  }
  const observed = {};
  for (const [name, expected] of Object.entries(requiredVerifyJwt)) {
    const actual = functions[name]?.verify_jwt;
    observed[name] = actual ?? null;
    if (actual === undefined) failures.push(`config.toml has no [functions.${name}] verify_jwt setting (expected ${expected})`);
    else if (actual !== expected) failures.push(`config.toml [functions.${name}] verify_jwt = ${actual}, expected ${expected}`);
  }
  return result('config_verify_jwt', 'config.toml verify_jwt policy for device-token, webhook and cron functions', {
    file: relative(root, file), expected: requiredVerifyJwt, observed,
  }, failures);
}

export async function checkReconciliationSqlStatic(root = repoRoot) {
  const file = join(root, reconciliationSqlPath);
  const failures = [];
  let checks = [];
  if (!existsSync(file)) failures.push(`Missing ${reconciliationSqlPath}`);
  else {
    const source = await readFile(file, 'utf8');
    if (conflictMarker.test(source)) failures.push(`Conflict marker in ${reconciliationSqlPath}`);
    checks = parseReconciliationSql(source).checks;
  }
  const names = checks.map((c) => c.name);
  for (const name of requiredReconciliationChecks) if (!names.includes(name)) failures.push(`Reconciliation check not defined: ${name}`);
  for (const check of checks) {
    if (!identifier.test(check.name)) failures.push(`Invalid check name: ${check.name}`);
    if (!requiredReconciliationChecks.includes(check.name)) failures.push(`Unexpected reconciliation check: ${check.name}`);
    if (names.filter((n) => n === check.name).length > 1) failures.push(`Duplicate reconciliation check: ${check.name}`);
    try { assertReadOnlyStatement(check.sql, check.name); } catch (error) { failures.push(error.message); }
    for (const req of check.requires) if (!qualifiedName.test(req)) failures.push(`${check.name}: invalid @requires "${req}"`);
  }
  return result('reconciliation_sql_static', 'Reconciliation SQL defines all gates as single read-only SELECT statements', {
    file: reconciliationSqlPath, checks: checks.map((c) => ({ name: c.name, requires: c.requires })),
  }, [...new Set(failures)]);
}

// ---------------------------------------------------------------------------
// Embedded PostgreSQL engines
// ---------------------------------------------------------------------------

const PG_BIN_DIRS = [
  '/opt/homebrew/opt/postgresql@16/bin', '/usr/local/opt/postgresql@16/bin',
  '/usr/lib/postgresql/16/bin', '/opt/homebrew/opt/postgresql@17/bin', '/usr/lib/postgresql/17/bin',
];

function findExecutable(name) {
  const dirs = [...(process.env.PATH ?? '').split(delimiter).filter(Boolean), ...PG_BIN_DIRS];
  for (const dir of dirs) {
    const candidate = join(dir, name);
    try { accessSync(candidate, fsConstants.X_OK); return candidate; } catch { /* keep looking */ }
  }
  return null;
}

export function detectNativePostgres() {
  const tools = Object.fromEntries(['initdb', 'pg_ctl', 'createdb', 'psql'].map((name) => [name, findExecutable(name)]));
  const missing = Object.entries(tools).filter(([, path]) => !path).map(([name]) => name);
  if (missing.length) return { available: false, reason: `missing ${missing.join(', ')}`, tools };
  const version = spawnSync(tools.pg_ctl, ['--version'], { encoding: 'utf8' }).stdout?.trim() ?? '';
  const major = Number(version.match(/\b(\d+)(?:\.\d+)?/)?.[1] ?? 0);
  if (major < 16) return { available: false, reason: `PostgreSQL ${major || 'unknown'} < 16 (${version})`, tools, version };
  return { available: true, tools, version, major };
}

export function detectPglite(root = repoRoot) {
  const harness = join(root, 'supabase', 'tests', 'schema-harness.mjs');
  const pkg = join(root, 'supabase', 'tests', 'node_modules', '@electric-sql', 'pglite', 'package.json');
  if (!existsSync(harness)) return { available: false, reason: 'supabase/tests/schema-harness.mjs not found' };
  if (!existsSync(pkg)) return { available: false, reason: 'PGlite not installed in supabase/tests/node_modules (run npm --prefix supabase/tests install)' };
  return { available: true, harness, pkg };
}

function runProcess(command, args, { input, env, timeoutMs = 120_000 } = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(command, args, { env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => { clearTimeout(timer); resolvePromise({ status: -1, stdout, stderr: `${stderr}${error.message}` }); });
    child.on('close', (status) => { clearTimeout(timer); resolvePromise({ status, stdout, stderr }); });
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

function freePort() {
  return new Promise((resolvePromise, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolvePromise(port));
    });
  });
}

const sqlLiteral = (value) => `'${String(value).replace(/'/g, "''")}'`;

// Unix domain socket paths are capped at 104 bytes (sun_path) on macOS/BSD and
// 108 on Linux, including the NUL terminator. PostgreSQL appends
// "/.s.PGSQL.<port>" (up to 16 bytes) to the -k directory, so leave headroom.
export const UNIX_SOCKET_DIR_MAX_BYTES = (platform() === 'linux' ? 108 : 104) - 1 - '/.s.PGSQL.65535'.length;

// A long TMPDIR (e.g. /private/var/folders/.../T/opencode) would push the
// cluster's socket past sun_path, so sockets always live under a short /tmp
// directory, separate from the data directory.
export async function createSocketDir() {
  const base = existsSync('/tmp') ? '/tmp' : tmpdir();
  const dir = await mkdtemp(join(base, 'pg_sock_'));
  if (Buffer.byteLength(dir) > UNIX_SOCKET_DIR_MAX_BYTES) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`Socket directory ${dir} exceeds the ${UNIX_SOCKET_DIR_MAX_BYTES}-byte Unix socket path limit`);
  }
  return dir;
}

// Splits a connection URL into a password-free URL for argv and a PGPASSWORD
// env entry, so the secret is never visible in `ps`.
export function splitDatabasePassword(url) {
  const parsed = new URL(url);
  const env = {};
  if (parsed.password) {
    env.PGPASSWORD = decodeURIComponent(parsed.password);
    parsed.password = '';
  }
  return { url: parsed.toString(), env };
}

// Wraps each named SELECT so one psql session prints one JSON line per check.
function jsonWrapped(name, sql) {
  if (!identifier.test(name)) throw new Error(`Invalid query name: ${name}`);
  return `select jsonb_build_object('check', ${sqlLiteral(name)}, 'rows', coalesce(jsonb_agg(t), '[]'::jsonb))::text from (${sql}) t;`;
}

function parseJsonLines(stdout, expectedNames) {
  const out = {};
  for (const line of stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    let parsed;
    try { parsed = JSON.parse(trimmed); } catch { continue; }
    if (typeof parsed?.check === 'string' && Array.isArray(parsed.rows)) out[parsed.check] = parsed.rows;
  }
  for (const name of expectedNames) if (!(name in out)) throw new Error(`No result returned for ${name}`);
  return out;
}

// Runs `pre` statements, then every query, then `post` statements, all in ONE
// psql session so BEGIN ... ROLLBACK spans the whole script.
export async function psqlSession(psql, url, { pre = [], queries = {}, post = [] }, env = {}) {
  const script = [
    ...pre.map((s) => `${s.replace(/;\s*$/, '')};`),
    ...Object.entries(queries).map(([name, sql]) => jsonWrapped(name, sql)),
    ...post.map((s) => `${s.replace(/;\s*$/, '')};`),
  ].join('\n');
  const connection = splitDatabasePassword(url);
  const run = await runProcess(psql, [connection.url, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-A', '-t'],
    { input: script, env: { PGCONNECT_TIMEOUT: '15', ...connection.env, ...env } });
  if (run.status !== 0) throw new Error(`psql exited ${run.status}: ${run.stderr.trim() || run.stdout.trim()}`);
  return parseJsonLines(run.stdout, Object.keys(queries));
}

// Mirror of the schema-harness bootstrap (supabase/tests/schema-harness.mjs):
// Supabase-managed roles/schemas and inert stand-ins for extensions that are not
// installable in a throwaway cluster. Keep in sync when migrations add needs.
const nativeBootstrap = `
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
  create table cron.job(jobid bigint generated always as identity primary key, jobname text unique, schedule text, command text);
  create function cron.schedule(job_name text, schedule text, command text) returns bigint language sql as $$
    insert into cron.job(jobname, schedule, command) values(job_name, schedule, command)
    on conflict(jobname) do update set schedule=excluded.schedule, command=excluded.command returning jobid
  $$;
  create function cron.unschedule(name text) returns boolean language sql as $$
    with removed as (delete from cron.job where jobname=name returning 1) select exists(select 1 from removed)
  $$;
  create function net.http_post(url text, headers jsonb, body jsonb) returns bigint language plpgsql as $$
    begin raise exception 'Network execution forbidden in rollout audit'; end
  $$;
  create function pgmq.create(queue_name text) returns void language plpgsql as $$ begin return; end $$;
  create function pgmq.send(queue_name text, payload jsonb) returns bigint language plpgsql as $$
    begin raise exception 'PGMQ runtime not implemented in rollout audit'; end
  $$;
  create function pgmq.read(queue_name text, vt integer, batch_size integer)
    returns table(msg_id bigint, read_ct integer, message jsonb) language plpgsql as $$
    begin raise exception 'PGMQ runtime not implemented in rollout audit'; end
  $$;
  create function pgmq.delete(queue_name text, message_id bigint) returns boolean language plpgsql as $$
    begin raise exception 'PGMQ runtime not implemented in rollout audit'; end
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
  alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant usage, select on sequences to anon, authenticated, service_role;
`;

const nativeExtensionOmissions = new Map([
  ['000001_core_schema.sql', ['create extension if not exists pgcrypto;']],
  ['000008_dashboard_parity_tables.sql', ['create extension if not exists pgcrypto;']],
  ['000006_cron_sweeps.sql', ['create extension if not exists pg_cron;']],
  ['000013_email_infra_resend.sql', [
    'CREATE EXTENSION IF NOT EXISTS pg_net SCHEMA extensions;',
    "DO $$ BEGIN\n  IF NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN\n    CREATE EXTENSION pg_cron;\n  END IF;\nEND $$;",
    'CREATE EXTENSION IF NOT EXISTS pgmq;',
  ]],
]);

const fx = (kind, n) => `${String(kind).padStart(8, '0')}-0000-4000-8000-${String(n).padStart(12, '0')}`;
const fixtureIds = {
  orgA: fx(1, 1), orgB: fx(1, 2), pod1: fx(2, 1), pod2: fx(2, 2), device1: fx(3, 1), device2: fx(3, 2),
  event1: fx(4, 1), event2: fx(4, 2), experience1: fx(5, 1), experience2: fx(5, 2),
  reservation1: fx(6, 1), reservation2: fx(6, 2), booking1: fx(8, 1), booking2: fx(8, 2),
};

// Two clean tenants covering every relation inspected by the reconciliation SQL.
export const cleanSeedSql = [1, 2].map((n) => {
  const org = fx(1, n), pod = fx(2, n), device = fx(3, n), event = fx(4, n), experience = fx(5, n), reservation = fx(6, n), command = fx(7, n), booking = fx(8, n);
  return `
    insert into public.organizations(id, name, slug) values ('${org}', 'Synthetic Tenant ${n}', 'synthetic-${n}');
    insert into public.pods(id, organization_id, name) values ('${pod}', '${org}', 'Pod ${n}');
    insert into public.pod_devices(id, organization_id, pod_id) values ('${device}', '${org}', '${pod}');
    insert into public.pod_device_commands(id, device_id, organization_id, command) values ('${command}', '${device}', '${org}', 'pause');
    insert into public.setup_requests(organization_id, pod_id, guest_name, requested_by) values ('${org}', '${pod}', 'Synthetic Guest', 'Synthetic Operator');
    insert into public.experiences(id, organization_id, name) values ('${experience}', '${org}', 'Synthetic Film');
    insert into public.timeslot_events(id, organization_id, name, event_date, start_time, end_time, time_zone, status, is_active)
      values ('${event}', '${org}', 'Synthetic Event', current_date + 7, '10:00', '12:00', 'UTC', 'upcoming', true);
    insert into public.event_experiences(organization_id, event_id, experience_id) values ('${org}', '${event}', '${experience}');
    insert into public.event_pods(organization_id, event_id, pod_id) values ('${org}', '${event}', '${pod}');
    insert into public.timeslot_reservations(id, organization_id, event_id, guest_name, film) values ('${reservation}', '${org}', '${event}', 'Synthetic Guest', 'Synthetic Film');
    insert into public.customer_bookings(id, organization_id, event_id, experience_id, reservation_id, pod_id, booking_code, guest_name, guest_email, timeslot)
      values ('${booking}', '${org}', '${event}', '${experience}', '${reservation}', '${pod}', 'SYNTHETIC-${n}', 'Synthetic Guest', 'guest@example.test', '10:00-10:30');`;
}).join('\n');

// Synthetic anomalies, applied under session_replication_role = replica so the
// NOT VALID tenant foreign keys and validation triggers do not reject them
// (exactly the historical rows those constraints were allowed to leave behind).
// Always executed inside a transaction that is rolled back.
export const dirtyFixtureSql = `
  set local session_replication_role = replica;
  insert into public.pod_devices(id, organization_id, pod_id) values ('${fx(3, 901)}', '${fixtureIds.orgA}', '${fixtureIds.pod2}');
  update public.pods set staged_experience_id = '${fx(5, 999)}' where id = '${fixtureIds.pod1}';
  alter table public.event_pods drop constraint event_pods_organization_required;
  insert into public.event_pods(id, organization_id, event_id, pod_id) values ('${fx(12, 901)}', null, '${fixtureIds.event1}', '${fixtureIds.pod2}');
  insert into public.timeslot_events(id, organization_id, name, event_date, start_time, end_time, time_zone, status)
    values ('${fx(4, 901)}', '${fixtureIds.orgA}', 'Dirty: no venue zone', current_date + 3, '10:00', '12:00', null, 'upcoming');
  insert into public.timeslot_events(id, organization_id, name, event_date, start_time, end_time, time_zone, status)
    values ('${fx(4, 902)}', '${fixtureIds.orgA}', 'Dirty: bogus venue zone', current_date + 3, '10:00', '12:00', 'Mars/Olympus_Mons', 'upcoming');
  insert into public.customer_bookings(id, organization_id, event_id, experience_id, booking_code, guest_name, guest_email, timeslot)
    values ('${fx(8, 901)}', '${fixtureIds.orgA}', '${fixtureIds.event1}', '${fixtureIds.experience1}', 'AUDIT-FIXTURE-1', 'Synthetic Guest', 'guest@example.test', '10:00-10:30');
  insert into public.booking_payment_intents(booking_id, organization_id, event_id, amount_cents, checkout_snapshot, stripe_session_id)
    values ('${fx(8, 901)}', '${fixtureIds.orgA}', '${fixtureIds.event1}', 1500, '{}', 'cs_test_audit_inflight');
  insert into public.customer_bookings(id, organization_id, event_id, experience_id, booking_code, guest_name, guest_email, timeslot)
    values ('${fx(8, 902)}', '${fixtureIds.orgA}', '${fixtureIds.event1}', '${fixtureIds.experience1}', 'AUDIT-FIXTURE-2', 'Synthetic Guest', 'guest@example.test', '10:30-11:00');
  insert into public.booking_payment_intents(booking_id, organization_id, event_id, amount_cents, checkout_snapshot, stripe_session_id, expires_at)
    values ('${fx(8, 902)}', '${fixtureIds.orgA}', '${fixtureIds.event1}', 1500, '{}', 'cs_test_audit_expired', now() - interval '1 hour');
`;

export const expectedDirtyAnomalies = {
  cross_tenant_fk_anomalies: [
    { source_table: 'pod_devices', reference_column: 'pod_id', reason: 'parent_organization_mismatch' },
    { source_table: 'pods', reference_column: 'staged_experience_id', reason: 'parent_missing' },
    { source_table: 'event_pods', reference_column: 'event_id', reason: 'child_organization_null' },
    { source_table: 'event_pods', reference_column: 'pod_id', reason: 'child_organization_null' },
  ],
  missing_venue_timezones: [{ reason: 'time_zone_null' }, { reason: 'time_zone_unknown' }],
  inflight_payment_intents: [{ reason: 'pending_inflight' }, { reason: 'pending_past_expiry' }],
};

export async function createPgliteEngine(root = repoRoot) {
  const detected = detectPglite(root);
  if (!detected.available) throw new Error(detected.reason);
  const harness = await import(pathToFileURL(detected.harness).href);
  const { db, applied } = await harness.createSchema({ seed: false });
  await db.exec(cleanSeedSql);
  const versionRow = await db.query('select version() as version');
  return {
    name: 'pglite',
    version: versionRow.rows[0].version,
    applied,
    async run({ pre = [], queries = {}, post = [] }) {
      const out = {};
      try {
        for (const statement of pre) await db.exec(statement);
        for (const [name, sql] of Object.entries(queries)) out[name] = (await db.query(sql)).rows;
      } finally {
        for (const statement of post) await db.exec(statement);
      }
      return out;
    },
    async close() { await db.close(); },
  };
}

export async function createNativeEngine(root = repoRoot) {
  const detected = detectNativePostgres();
  if (!detected.available) throw new Error(detected.reason);
  const { tools } = detected;
  const tmp = await mkdtemp(join(tmpdir(), 'poetics_rollout_audit_'));
  const data = join(tmp, 'data');
  let socketDir = null;
  const port = await freePort();
  const stop = () => {
    spawnSync(tools.pg_ctl, ['-D', data, '-m', 'fast', 'stop'], { stdio: 'ignore' });
    rmSync(tmp, { recursive: true, force: true });
    if (socketDir) rmSync(socketDir, { recursive: true, force: true });
  };
  process.once('exit', stop);
  try {
    socketDir = await createSocketDir();
    const init = await runProcess(tools.initdb, ['-D', data, '-U', 'postgres', '-A', 'trust', '--no-sync']);
    if (init.status !== 0) throw new Error(`initdb failed: ${init.stderr}`);
    const start = await runProcess(tools.pg_ctl, ['-D', data, '-w', '-t', '60', '-l', join(tmp, 'postgres.log'),
      '-o', `-p ${port} -k ${socketDir} -h 127.0.0.1 -c fsync=off`, 'start']);
    if (start.status !== 0) throw new Error(`pg_ctl start failed: ${start.stderr}`);
    const created = await runProcess(tools.createdb, ['-h', '127.0.0.1', '-p', String(port), '-U', 'postgres', 'poetics_audit_fixture']);
    if (created.status !== 0) throw new Error(`createdb failed: ${created.stderr}`);
    const url = `postgresql://postgres@127.0.0.1:${port}/poetics_audit_fixture`;
    const exec = async (sql, label) => {
      const run = await runProcess(tools.psql, [url, '-X', '-q', '-v', 'ON_ERROR_STOP=1'], { input: sql });
      if (run.status !== 0) throw new Error(`${label} failed: ${run.stderr.trim()}`);
    };
    await exec(nativeBootstrap, 'bootstrap');
    const applied = [];
    const files = (await readdir(join(root, 'supabase', 'migrations'))).filter((n) => n.endsWith('.sql')).sort();
    for (const name of files) {
      if (!expectedMigrations.includes(name)) throw new Error(`Refusing to execute unreviewed migration: ${name}`);
      if (productionDataMigrations.includes(name)) continue;
      let sql = await readFile(join(root, 'supabase', 'migrations', name), 'utf8');
      for (const omission of nativeExtensionOmissions.get(name) ?? []) {
        if (sql.split(omission).length !== 2) throw new Error(`Extension omission must match exactly once: ${name}`);
        sql = sql.replace(omission, '-- Extension supplied by rollout audit bootstrap.');
      }
      await exec(sql, `migration ${name}`);
      applied.push(name);
    }
    await exec(cleanSeedSql, 'clean seed');
    const version = (await psqlSession(tools.psql, url, { queries: { v: 'select version() as version' } })).v[0].version;
    return {
      name: 'native', version, applied, url, psql: tools.psql, socketDir,
      run: (session) => psqlSession(tools.psql, url, session),
      async close() { process.off('exit', stop); stop(); },
    };
  } catch (error) {
    process.off('exit', stop);
    stop();
    throw error;
  }
}

export async function selectEngine(root = repoRoot, preference = 'auto') {
  if (preference === 'none') return { engine: null, reason: 'embedded execution disabled (--engine none)' };
  const pglite = detectPglite(root);
  const native = detectNativePostgres();
  if (preference === 'pglite' || (preference === 'auto' && pglite.available)) {
    if (!pglite.available) throw new Error(`PGlite engine unavailable: ${pglite.reason}`);
    return { engine: await createPgliteEngine(root) };
  }
  if (preference === 'native' || (preference === 'auto' && native.available)) {
    if (!native.available) throw new Error(`Native PostgreSQL engine unavailable: ${native.reason}`);
    return { engine: await createNativeEngine(root) };
  }
  return { engine: null, reason: `no embedded PostgreSQL available (PGlite: ${pglite.reason}; native: ${native.reason})` };
}

const countBy = (rows) => Object.fromEntries(Object.entries(rows).map(([name, list]) => [name, list.length]));

function matches(row, expected) {
  return Object.entries(expected).every(([key, value]) => row[key] === value);
}

// Clean seed must produce zero anomalies; the dirty fixture must surface every
// expected anomaly; and after ROLLBACK the database must be clean again.
export async function executeReconciliationSql({ root = repoRoot, enginePreference = 'auto', checks } = {}) {
  const id = 'reconciliation_sql_execution';
  const title = 'Reconciliation SQL executed against clean seed and rolled-back dirty fixture';
  checks ??= await loadReconciliationChecks(root);
  const queries = Object.fromEntries(checks.map((c) => [c.name, c.sql]));
  let selection;
  try { selection = await selectEngine(root, enginePreference); } catch (error) {
    return result(id, title, { engine: enginePreference }, [`Embedded PostgreSQL bootstrap failed: ${error.message}`]);
  }
  if (!selection.engine) return skipped(id, title, selection.reason, { engine: null });
  const { engine } = selection;
  const failures = [];
  const details = { engine: engine.name, version: engine.version, migrations_applied: engine.applied.length, production_data_imports_skipped: productionDataMigrations };
  try {
    const clean = await engine.run({ queries });
    details.clean_counts = countBy(clean);
    for (const [name, rows] of Object.entries(clean)) {
      if (rows.length) failures.push(`Clean seed reported ${rows.length} ${name} anomalies: ${JSON.stringify(rows.slice(0, 3))}`);
    }
    const dirty = await engine.run({ pre: ['begin', dirtyFixtureSql], queries, post: ['rollback'] });
    details.dirty_counts = countBy(dirty);
    details.dirty_reasons = Object.fromEntries(Object.entries(dirty).map(([name, rows]) => [name, rows.map((r) => r.reason).sort()]));
    for (const [name, expectations] of Object.entries(expectedDirtyAnomalies)) {
      const rows = dirty[name] ?? [];
      for (const expected of expectations) {
        if (!rows.some((row) => matches(row, expected))) failures.push(`Dirty fixture did not surface ${name} anomaly ${JSON.stringify(expected)}`);
      }
      if (rows.length !== expectations.length) failures.push(`Dirty fixture produced ${rows.length} ${name} rows, expected ${expectations.length}`);
    }
    const after = await engine.run({ queries });
    details.after_rollback_counts = countBy(after);
    for (const [name, rows] of Object.entries(after)) {
      if (rows.length) failures.push(`Dirty fixture leaked ${rows.length} ${name} rows after rollback`);
    }
  } catch (error) {
    failures.push(`Reconciliation SQL execution failed: ${error.message}`);
  } finally {
    await engine.close();
  }
  return result(id, title, details, failures);
}

// ---------------------------------------------------------------------------
// Live (staging/production) read-only inspection
// ---------------------------------------------------------------------------

export function redactDatabaseUrl(url) {
  const parsed = new URL(url);
  if (!['postgres:', 'postgresql:'].includes(parsed.protocol)) throw new Error('--db-url must use postgres:// or postgresql://');
  return `${parsed.protocol}//${parsed.username ? `${parsed.username}@` : ''}${parsed.host}${parsed.pathname}`;
}

// The database never receives anything but SET/BEGIN READ ONLY/SELECT/ROLLBACK.
export const liveSessionPreamble = [
  'set default_transaction_read_only = on',
  "set statement_timeout = '120s'",
  'begin read only',
];

function requirementProbe(req) {
  if (!qualifiedName.test(req)) throw new Error(`Invalid @requires "${req}"`);
  const [schema, table, column] = req.split('.');
  if (!column) return `select to_regclass(${sqlLiteral(`${schema}.${table}`)}) is not null as present`;
  return `select exists (select 1 from information_schema.columns where table_schema = ${sqlLiteral(schema)} and table_name = ${sqlLiteral(table)} and column_name = ${sqlLiteral(column)}) as present`;
}

export async function runLiveAudit({ dbUrl, checks, psql = findExecutable('psql'), sampleLimit = 25 }) {
  const target = redactDatabaseUrl(dbUrl);
  if (!psql) throw new Error('psql is required for --db-url inspection but was not found on PATH');
  for (const check of checks) assertReadOnlyStatement(check.sql, check.name);
  const requirements = [...new Set(checks.flatMap((c) => c.requires))];
  const probes = {
    server: "select version() as version, current_database() as database, current_setting('default_transaction_read_only') as default_transaction_read_only, current_setting('transaction_read_only') as transaction_read_only",
    ...Object.fromEntries(requirements.map((req, i) => [`requirement_${i}`, requirementProbe(req)])),
  };
  const probed = await psqlSession(psql, dbUrl, { pre: liveSessionPreamble, queries: probes, post: ['rollback'] });
  const present = Object.fromEntries(requirements.map((req, i) => [req, probed[`requirement_${i}`][0].present === true]));
  const server = probed.server[0];
  const session = { target, server, requirements: present };
  const results = [];
  if (server.transaction_read_only !== 'on' || server.default_transaction_read_only !== 'on') {
    throw new Error(`Read-only guard not confirmed by server (transaction_read_only=${server.transaction_read_only})`);
  }
  const runnable = checks.filter((c) => c.requires.every((req) => present[req]));
  const queries = Object.fromEntries(runnable.map((c) => [c.name, c.sql]));
  const rows = runnable.length ? await psqlSession(psql, dbUrl, { pre: liveSessionPreamble, queries, post: ['rollback'] }) : {};
  for (const check of checks) {
    const id = `live_${check.name}`;
    const title = `Live reconciliation gate: ${check.name}`;
    const missing = check.requires.filter((req) => !present[req]);
    if (missing.length) {
      results.push(skipped(id, title, `relation(s) not present on target (October migration not applied yet): ${missing.join(', ')}`, { target }));
      continue;
    }
    const found = rows[check.name];
    results.push(result(id, title, { target, anomaly_count: found.length, sample: found.slice(0, sampleLimit) },
      found.length ? [`${found.length} ${check.name} row(s) require reconciliation before promotion`] : []));
  }
  return { session, results };
}

// ---------------------------------------------------------------------------
// Orchestration
// ---------------------------------------------------------------------------

export async function runAudit({ root = repoRoot, mode = 'hermetic', dbUrl = null, enginePreference = 'auto', output = defaultOutput, cwd = process.cwd(), log = () => {} } = {}) {
  const started = new Date();
  const checks = [
    await checkMigrations(root),
    await checkEdgeFunctions(root),
    await checkConfigVerifyJwt(root),
    await checkReconciliationSqlStatic(root),
  ];
  for (const check of checks) log(check);
  const reconciliationStatic = checks[3];
  let reconciliationChecks = [];
  if (reconciliationStatic.status === 'pass') reconciliationChecks = await loadReconciliationChecks(root);

  const executionTitle = 'Reconciliation SQL executed against clean seed and rolled-back dirty fixture';
  const execution = reconciliationStatic.status === 'pass'
    ? await executeReconciliationSql({ root, enginePreference, checks: reconciliationChecks })
    : skipped('reconciliation_sql_execution', executionTitle, 'static reconciliation SQL check failed');
  checks.push(execution);
  log(execution);

  let live = null;
  if (mode === 'live') {
    const title = 'Live read-only reconciliation session';
    if (reconciliationStatic.status !== 'pass') {
      const r = skipped('live_session', title, 'static reconciliation SQL check failed');
      checks.push(r); log(r);
    } else {
      try {
        const outcome = await runLiveAudit({ dbUrl, checks: reconciliationChecks });
        live = outcome.session;
        const r = result('live_session', title, { ...outcome.session, read_only: true });
        checks.push(r); log(r);
        for (const check of outcome.results) { checks.push(check); log(check); }
      } catch (error) {
        const r = result('live_session', title, { target: safeRedact(dbUrl), read_only: true }, [error.message]);
        checks.push(r); log(r);
      }
    }
  }

  const summary = {
    total: checks.length,
    passed: checks.filter((c) => c.status === 'pass').length,
    failed: checks.filter((c) => c.status === 'fail').length,
    skipped: checks.filter((c) => c.status === 'skip').length,
  };
  const report = {
    tool: 'production_rollout_audit',
    schema_version: 1,
    generated_at: started.toISOString(),
    duration_ms: Date.now() - started.getTime(),
    mode,
    status: summary.failed ? 'fail' : 'pass',
    root: relative(cwd, root) || '.',
    node: process.version,
    inventory: {
      migrations_expected: expectedMigrations.length,
      edge_functions_required: requiredEdgeFunctions.length,
      reconciliation_checks_required: requiredReconciliationChecks,
    },
    live,
    summary,
    checks,
  };
  const outputPath = isAbsolute(output) ? output : resolve(cwd, output);
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, `${JSON.stringify(report, jsonReplacer, 2)}\n`);
  return { report, outputPath };
}

function safeRedact(url) {
  try { return redactDatabaseUrl(url); } catch { return '<invalid url>'; }
}

function jsonReplacer(_key, value) {
  return typeof value === 'bigint' ? value.toString() : value;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

export function parseArgs(argv, env = process.env) {
  const options = { mode: null, dbUrl: null, output: defaultOutput, enginePreference: 'auto', root: repoRoot, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) throw new Error(`${arg} requires a value`);
      i += 1;
      return value;
    };
    if (arg === '--hermetic') options.mode = 'hermetic';
    else if (arg === '--db-url') { options.dbUrl = next(); options.mode = options.mode ?? 'live'; }
    else if (arg === '--output') options.output = next();
    else if (arg === '--engine') options.enginePreference = next();
    else if (arg === '--root') options.root = resolve(next());
    else if (arg === '--help' || arg === '-h') options.help = true;
    else throw new Error(`Unknown argument: ${arg}`);
  }
  if (!['auto', 'pglite', 'native', 'none'].includes(options.enginePreference)) throw new Error(`--engine must be auto|pglite|native|none`);
  if (options.mode === 'hermetic' && options.dbUrl) throw new Error('--hermetic and --db-url are mutually exclusive');
  if (options.mode === null) {
    if (env.POSTGRES_AUDIT_URL) { options.dbUrl = env.POSTGRES_AUDIT_URL; options.mode = 'live'; }
    else options.mode = 'hermetic';
  }
  if (options.mode === 'live') redactDatabaseUrl(options.dbUrl);
  return options;
}

const usage = `Usage: node scripts/production_rollout_audit.mjs [options]

  --hermetic           Static pre-flight checks + embedded PostgreSQL execution (default)
  --db-url <url>       Additionally inspect a live database, read-only (or POSTGRES_AUDIT_URL)
  --output <path>      JSON report path (default: ${defaultOutput})
  --engine <name>      Embedded engine: auto | pglite | native | none (default: auto)
  --root <dir>         Repository root to audit (default: this checkout)
  --help               Show this help

Exit codes: 0 all checks passed (skips allowed), 1 at least one check failed, 2 usage error.`;

function printCheck(check) {
  const icon = { pass: '✔', fail: '✖', skip: '○' }[check.status];
  console.log(`${icon} ${check.id}: ${check.title}`);
  if (check.status === 'skip') console.log(`    skipped: ${check.details.reason}`);
  for (const failure of check.failures) console.log(`    - ${failure}`);
}

export async function main(argv = process.argv.slice(2)) {
  let options;
  try { options = parseArgs(argv); } catch (error) {
    console.error(`Error: ${error.message}\n\n${usage}`);
    return 2;
  }
  if (options.help) { console.log(usage); return 0; }
  console.log(`Poetics production rollout audit — mode: ${options.mode}${options.dbUrl ? ` (${redactDatabaseUrl(options.dbUrl)})` : ''}`);
  const { report, outputPath } = await runAudit({ ...options, log: printCheck });
  const { summary } = report;
  console.log(`\n${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped — report: ${relative(process.cwd(), outputPath)}`);
  console.log(report.status === 'pass' ? 'RESULT: PASS' : 'RESULT: FAIL');
  return report.status === 'pass' ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => { process.exitCode = code; }, (error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
