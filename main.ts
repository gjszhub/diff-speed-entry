// main.ts — driver for the diff-speed entry.
// Reads /input/cases.json, diffs each case with solve.js, writes
// /output/answers.json (a JSON array of patch strings, one per case).

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

// Turn off incremental marking before the solver loads: it keeps the
// garbage collector from interrupting the long, allocation-light search.
process.execArgv.push('--no-incremental-marking');

const { run } = await import('./solve.js');

const inPath = '/input/cases.json';
const outPath = '/output/answers.json';

const raw = readFileSync(inPath, 'utf8');
const cases = JSON.parse(raw);

const answers = [];
for (const c of cases) {
  answers.push(run(c.input));
}

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify(answers));
