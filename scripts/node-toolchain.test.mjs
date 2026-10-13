import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { assertSupportedNode } from './node-runtime.mjs';

const runner = resolve('scripts/pnpm.mjs');
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'poetics toolchain '));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = join(dir, 'pnpm.cjs');
  writeFileSync(cli, `const { spawnSync } = require('node:child_process');
    console.log(JSON.stringify({ node: process.execPath, args: process.argv.slice(2),
      nested: spawnSync('node', ['-p', 'process.execPath'], {encoding:'utf8'}).stdout.trim(),
      network: process.env.COREPACK_ENABLE_NETWORK }));`);
  const env = { ...process.env, POETICS_PNPM_CLI: '', npm_execpath: '', PATH: `${dir}${delimiter}${process.env.PATH}` };
  return { dir, cli, env };
}
function run(env, args = []) {
  return spawnSync(process.execPath, [runner, ...args], { env, encoding: 'utf8' });
}

test('runtime policy permits pinned 24 and verified 26, rejects unverified majors', () => {
  for (const version of ['24.0.0', '26.10.0']) assert.doesNotThrow(() => assertSupportedNode(version));
  for (const version of ['20.20.2', '22.19.0', '25.0.0', '27.0.0']) {
    assert.throws(() => assertSupportedNode(version), /unsupported/);
  }
});

test('explicit JS entry preserves exact Node for pnpm and nested node commands', (t) => {
  const { cli, env } = fixture(t);
  // A caller's PATH may otherwise prefer a wrong runtime.
  writeFileSync(join(cli, '..', 'node'), '#!/bin/sh\necho wrong-node\n', { mode: 0o755 });
  const result = run({ ...env, POETICS_PNPM_CLI: cli }, ['--filter', 'package with spaces', 'test']);
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    node: process.execPath, nested: process.execPath, args: ['--filter', 'package with spaces', 'test'], network: '0',
  });
});

test('package scripts reuse npm_execpath rather than a user pnpm shell wrapper', (t) => {
  const { dir, cli, env } = fixture(t);
  writeFileSync(join(dir, 'pnpm'), '#!/bin/sh\necho WRONG_WRAPPER\nexit 99\n', { mode: 0o755 });
  const result = run({ ...env, npm_execpath: cli }, ['--version']);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).node, process.execPath);
});

test('direct gate discovers an installed pnpm JS symlink', (t) => {
  const { dir, cli, env } = fixture(t);
  writeFileSync(cli, '#!/usr/bin/env node\nconsole.log(process.version);\n', { mode: 0o755 });
  chmodSync(cli, 0o755);
  symlinkSync(cli, join(dir, 'pnpm'));
  const result = run(env);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), process.version);
});

test('direct gate rejects a shell wrapper without executing it', (t) => {
  const { dir, env } = fixture(t);
  writeFileSync(join(dir, 'pnpm'), '#!/bin/sh\necho WRONG_WRAPPER\nexit 99\n', { mode: 0o755 });
  const result = run(env);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /POETICS_PNPM_CLI/);
  assert.equal(result.stdout, '');
});

test('pnpm failure exit status is preserved', (t) => {
  const { cli, env } = fixture(t);
  writeFileSync(cli, 'process.exit(7);');
  assert.equal(run({ ...env, POETICS_PNPM_CLI: cli }).status, 7);
});
