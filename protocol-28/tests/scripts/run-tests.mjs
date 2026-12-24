/**
 * Runs the canister tests on a Node.js that can load them.
 *
 * Compiled canisters use 64-bit memory and tables, which Node 22 cannot load.
 * On an older Node this fetches a pinned Node 24 from npm for this run only;
 * nothing is installed globally and no test is skipped.
 */
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const FALLBACK_NODE = 'node@24.24.0';
// (module (table i64 0 funcref)): valid only where 64-bit tables are supported.
const TABLE64_PROBE = Uint8Array.of(0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, 4, 4, 1, 0x70, 4, 0);

const vitest = join(dirname(createRequire(import.meta.url).resolve('vitest/package.json')), 'vitest.mjs');
const args = [vitest, 'run', ...process.argv.slice(2)];

const [command, commandArgs] = WebAssembly.validate(TABLE64_PROBE)
  ? [process.execPath, args]
  : ['npx', ['--yes', `--package=${FALLBACK_NODE}`, '--', 'node', ...args]];
if (command === 'npx') {
  console.log(`Node ${process.version} cannot load 64-bit canisters; running these tests on ${FALLBACK_NODE}.`);
}

const result = spawnSync(command, commandArgs, { stdio: 'inherit' });
if (result.error) console.error(result.error.message);
process.exit(result.status ?? 1);
