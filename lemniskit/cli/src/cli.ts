#!/usr/bin/env node

/**
 * Lemniskit CLI
 * Real command-line tooling for LEMNIS (ICP Protocol 28 + Akash Network).
 * All mock echo stubs have been replaced with @lemnis/sdk logic and real network probes.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import chalk from 'chalk';
import { Command } from 'commander';
import {
  DEFAULT_MARKUP_PERCENT,
  checkReplicaStatus,
  createStarterManifestYaml,
  estimateProjectSavings,
  formatUsd,
  generateAkashSdl,
  parseLemnisYaml,
} from '@lemnis/sdk';
import { formatEstimateTable } from './formatters.js';

const DEFAULT_MANIFEST_FILE = 'lemnis.yaml';
const LOCAL_REPLICA_HOST = 'http://127.0.0.1:8080';
const MAINNET_REPLICA_HOST = 'https://icp-api.io';
const AKASH_CONSOLE_URL = 'https://console.akash.network';

function readManifestFile(filePath: string) {
  const fullPath = resolve(process.cwd(), filePath);
  if (!existsSync(fullPath)) {
    throw new Error(`Manifest file not found: ${fullPath}. Run "lemniskit init" to create one.`);
  }
  const raw = readFileSync(fullPath, 'utf8');
  try {
    return parseLemnisYaml(raw);
  } catch (err) {
    // js-yaml appends a multi-line code frame; keep the first line and name the file instead.
    const firstLine = (err instanceof Error ? err.message : String(err)).split('\n')[0].trim();
    throw new Error(`${fullPath}: ${firstLine.replace(/^Invalid lemnis\.yaml: /, '')}`);
  }
}

/** Report a failure so a person can read it, and with --json so a script can too. */
function fail(prefix: string, err: unknown, json = false): void {
  const message = err instanceof Error ? err.message : String(err);
  if (json) {
    console.log(JSON.stringify({ error: message }, null, 2));
  } else {
    console.error(chalk.red(`${prefix}: ${message}`));
  }
  process.exitCode = 1;
}

function printDeploymentPlan(file: string): void {
  const { manifest, warnings } = readManifestFile(file);
  const estimate = estimateProjectSavings(manifest, DEFAULT_MARKUP_PERCENT);
  console.log(chalk.bold(`Deployment plan for ${manifest.project}`));
  for (const line of estimate.services) {
    console.log(`  ${line.service}: ${line.specSummary}, price limit ${formatUsd(line.bidCapMonthlyUsd)}/mo`);
  }
  console.log(
    `  Estimated ${formatUsd(estimate.totalLemnisMonthlyUsd)}/mo, against ${formatUsd(estimate.totalAwsMonthlyUsd)}/mo on AWS on-demand (${estimate.totalSavedPercent}% saved)`,
  );
  for (const warning of warnings) console.log(chalk.yellow(`  ! ${warning}`));
}

export function createCliProgram(): Command {
  const program = new Command();

  program
    .name('lemniskit')
    .description('CLI for LEMNIS — Decentralized Cloud Platform on ICP + Akash')
    .version('0.2.0');

  program
    .command('init [project-name]')
    .description('Generate a validated starter lemnis.yaml manifest')
    .option('-o, --out <file>', 'Output manifest path', DEFAULT_MANIFEST_FILE)
    .option('--aws <instance>', 'Size it like the AWS instance you run today (e.g. m7i.large), or "fargate"')
    .option('--force', 'Overwrite an existing manifest file', false)
    .action((projectName: string | undefined, opts: { out: string; aws?: string; force: boolean }) => {
      const targetPath = resolve(process.cwd(), opts.out);
      if (existsSync(targetPath) && !opts.force) {
        console.error(chalk.red(`Error: ${targetPath} already exists. Pass --force to overwrite.`));
        process.exitCode = 1;
        return;
      }
      try {
        const yaml = createStarterManifestYaml(projectName ?? 'my-lemnis-app', { awsInstance: opts.aws });
        writeFileSync(targetPath, yaml, 'utf8');
      } catch (err) {
        fail('Could not create the file', err);
        return;
      }
      console.log(chalk.green(`Created ${opts.out}`));
      console.log(chalk.gray('Next steps:'));
      console.log(chalk.gray(`  1. lemniskit validate -f ${opts.out}`));
      console.log(chalk.gray(`  2. lemniskit estimate -f ${opts.out}`));
      console.log(chalk.gray(`  3. lemniskit sdl -f ${opts.out}`));
    });

  program
    .command('validate')
    .description('Validate a lemnis.yaml manifest and report security warnings')
    .option('-f, --file <file>', 'Path to lemnis.yaml', DEFAULT_MANIFEST_FILE)
    .option('--json', 'Output machine-readable JSON', false)
    .action((opts: { file: string; json: boolean }) => {
      try {
        const { manifest, warnings } = readManifestFile(opts.file);
        if (opts.json) {
          console.log(JSON.stringify({ valid: true, project: manifest.project, services: Object.keys(manifest.services), warnings }, null, 2));
          return;
        }
        console.log(chalk.green(`Valid manifest for project "${manifest.project}" (${Object.keys(manifest.services).length} service(s)).`));
        for (const warning of warnings) {
          console.log(chalk.yellow(`  ! ${warning}`));
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (opts.json) {
          console.log(JSON.stringify({ valid: false, error: msg }, null, 2));
        } else {
          console.error(chalk.red(`Validation failed: ${msg}`));
        }
        process.exitCode = 1;
      }
    });

  program
    .command('estimate')
    .description('Estimate monthly AWS on-demand vs LEMNIS cost and bid caps')
    .option('-f, --file <file>', 'Path to lemnis.yaml', DEFAULT_MANIFEST_FILE)
    .option('-m, --markup <percent>', 'LEMNIS markup percent (0-25)', String(DEFAULT_MARKUP_PERCENT))
    .option('--json', 'Output machine-readable JSON', false)
    .action((opts: { file: string; markup: string; json: boolean }) => {
      try {
        const markup = Number(opts.markup);
        const { manifest, warnings } = readManifestFile(opts.file);
        const estimate = estimateProjectSavings(manifest, markup);
        if (opts.json) {
          console.log(JSON.stringify({ estimate, warnings }, null, 2));
          return;
        }
        console.log(formatEstimateTable(estimate));
        for (const warning of warnings) {
          console.log(chalk.yellow(`  ! ${warning}`));
        }
      } catch (err) {
        fail('Estimate failed', err, opts.json);
      }
    });

  program
    .command('sdl')
    .description('Generate deterministic Akash SDL v2.0 from lemnis.yaml')
    .option('-f, --file <file>', 'Path to lemnis.yaml', DEFAULT_MANIFEST_FILE)
    .option('-m, --markup <percent>', 'LEMNIS markup percent (0-25)', String(DEFAULT_MARKUP_PERCENT))
    .option('-o, --out <file>', 'Write SDL to file instead of stdout')
    .action((opts: { file: string; markup: string; out?: string }) => {
      try {
        const { manifest, warnings } = readManifestFile(opts.file);
        const sdl = generateAkashSdl(manifest, Number(opts.markup));
        // On stderr, so `lemniskit sdl > deploy.yaml` still writes a clean file.
        for (const warning of warnings) console.error(chalk.yellow(`  ! ${warning}`));
        if (opts.out) {
          writeFileSync(resolve(process.cwd(), opts.out), sdl, 'utf8');
          console.log(chalk.green(`Wrote Akash SDL v2.0 to ${opts.out}`));
        } else {
          process.stdout.write(sdl);
        }
      } catch (err) {
        fail('SDL generation failed', err);
      }
    });

  program
    .command('status')
    .description('Check real reachability of the ICP replica endpoint')
    .option('-n, --network <network>', 'Network (local | ic)', 'local')
    .option('--host <url>', 'Explicit ICP replica URL override')
    .option('--json', 'Output machine-readable JSON', false)
    .action(async (opts: { network: string; host?: string; json: boolean }) => {
      const host = opts.host ?? (opts.network === 'ic' ? MAINNET_REPLICA_HOST : LOCAL_REPLICA_HOST);
      const report = await checkReplicaStatus(host);
      if (opts.json) {
        console.log(JSON.stringify(report, null, 2));
      } else if (report.reachable) {
        console.log(chalk.green(`● Reachable: ${report.host} (${report.latencyMs}ms)`));
      } else {
        console.log(chalk.red(`○ Unreachable: ${report.host} (${report.error ?? 'connection failed'})`));
      }
      if (!report.reachable) {
        process.exitCode = 1;
      }
    });

  program
    .command('deploy')
    .description('Show the deployment plan (LEMNIS cannot submit deployments yet)')
    .option('-f, --file <file>', 'Path to lemnis.yaml', DEFAULT_MANIFEST_FILE)
    .option('--dry-run', 'Only show the plan', false)
    .action((opts: { file: string; dryRun: boolean }) => {
      try {
        printDeploymentPlan(opts.file);
      } catch (err) {
        fail('Deploy failed', err);
        return;
      }
      if (opts.dryRun) {
        console.log(chalk.green('Dry run: nothing was deployed.'));
        return;
      }
      // A script must not mistake this for a finished deployment.
      console.error(chalk.red('Nothing was deployed: LEMNIS cannot submit deployments yet.'));
      console.error(chalk.gray(`To run it on Akash yourself, write the file with "lemniskit sdl -f ${opts.file} -o deploy.yaml"`));
      console.error(chalk.gray(`and upload deploy.yaml at ${AKASH_CONSOLE_URL}.`));
      process.exitCode = 1;
    });

  return program;
}

const isDirectRun = process.argv[1]?.endsWith('cli.js') || process.argv[1]?.endsWith('cli.ts');
if (isDirectRun) {
  createCliProgram().parse();
}
