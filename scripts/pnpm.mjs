#!/usr/bin/env node
// Run the installed pnpm JS entry with this exact Node executable. Never install
// a toolchain or source a user shell wrapper during verification.
import { accessSync, constants, realpathSync } from 'node:fs';
import { basename, delimiter, dirname, extname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { assertSupportedNode } from './node-runtime.mjs';

try {
  assertSupportedNode();
  let candidate = process.env.POETICS_PNPM_CLI || process.env.npm_execpath;
  if (!candidate) {
    for (const directory of (process.env.PATH || '').split(delimiter)) {
      const file = join(directory, 'pnpm');
      try {
        accessSync(file, constants.X_OK);
        candidate = file;
        break;
      } catch { /* Try the next PATH entry. */ }
    }
  }
  if (!candidate) throw new Error('pnpm is not installed. Install the packageManager version from package.json.');
  const cli = realpathSync(candidate);
  if (!/^pnpm(?:\.|$)/.test(basename(cli)) || !['.js', '.cjs', '.mjs'].includes(extname(cli))) {
    throw new Error(`Cannot run pnpm JS entry from ${cli}. Set POETICS_PNPM_CLI to the installed pnpm/Corepack pnpm JS entry; shell wrappers are not executed.`);
  }
  if (process.argv[2] === '--check-runtime') {
    console.log(`Verification runtime: Node ${process.versions.node} (${process.execPath}); pnpm CLI: ${cli}`);
  } else {
    const result = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], {
      stdio: 'inherit',
      env: {
        ...process.env,
        PATH: `${dirname(process.execPath)}${delimiter}${process.env.PATH || ''}`,
        POETICS_PNPM_CLI: cli,
        // Verification uses the already installed packageManager, never a download.
        COREPACK_ENABLE_NETWORK: '0',
      },
    });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} catch (error) {
  console.error(`Toolchain prerequisite failed: ${error.message}`);
  process.exitCode = 1;
}
