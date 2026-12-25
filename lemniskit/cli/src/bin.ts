#!/usr/bin/env node
/** What `lemniskit` runs. Kept apart from cli.ts so that importing the program never starts it. */
import { createCliProgram } from './cli.js';

await createCliProgram().parseAsync();
