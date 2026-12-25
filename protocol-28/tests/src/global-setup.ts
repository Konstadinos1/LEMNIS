import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';
import type { TestProject } from 'vitest/node';
import { CANISTERS, type CanisterName } from './canisters';

declare module 'vitest' {
  export interface ProvidedContext {
    compiledDir: string;
  }
}

const WORKER = new URL('../scripts/compile-worker.mjs', import.meta.url);

function compile(name: CanisterName, outDir: string): Promise<void> {
  const sourcePath = fileURLToPath(new URL(`../../${name}/main.mo`, import.meta.url));
  return new Promise((resolve, reject) => {
    const worker = new Worker(WORKER, { workerData: { name, sourcePath, outDir } });
    worker.once('error', reject);
    worker.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`Compiling ${name} exited with ${code}`))));
  });
}

/** Compile all canisters once, side by side, and share the results with every test file. */
export default async function setup(project: TestProject): Promise<() => void> {
  const outDir = mkdtempSync(join(tmpdir(), 'protocol-28-'));
  await Promise.all(CANISTERS.map((name) => compile(name, outDir)));
  project.provide('compiledDir', outDir);
  return () => rmSync(outDir, { recursive: true, force: true });
}
