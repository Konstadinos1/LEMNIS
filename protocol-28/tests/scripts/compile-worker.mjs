/** Compiles one canister with the JavaScript build of the Motoko compiler. */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { workerData } from 'node:worker_threads';

const require = createRequire(import.meta.url);
const motoko = require('motoko');
const { name, sourcePath, outDir } = workerData;

motoko.loadPackage(require('motoko/packages/latest/base.json'));
motoko.write(`${name}.mo`, readFileSync(sourcePath, 'utf8'));

const diagnostics = motoko.check(`${name}.mo`);
writeFileSync(join(outDir, `${name}.json`), JSON.stringify({ diagnostics }));
writeFileSync(join(outDir, `${name}.wasm`), motoko.wasm(`${name}.mo`, 'ic').wasm);
