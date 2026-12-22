#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const evalsDir = path.join(repoRoot, 'evals');
const casesPath = path.join(evalsDir, 'cases.json');
const tsResultsPath = path.join(evalsDir, 'ts-results.json');
const pythonScriptPath = path.join(repoRoot, 'python', 'parity_eval.py');

fs.mkdirSync(evalsDir, { recursive: true });

// 1. Evaluate all 60 TypeScript cases via tsx loader
const tsEvalCode = `
import { EVAL_CASES, runAllEvalCases } from './packages/engine/src/evalFixtures.ts';
import { canonicalJson } from './packages/engine/src/canonical.ts';

const run = runAllEvalCases();
const payload = {
  cases: EVAL_CASES,
  run: {
    total: run.total,
    passed: run.passed,
    bundleSha256: run.bundleSha256,
    results: run.results.map((r) => ({
      id: r.id,
      suite: r.suite,
      title: r.title,
      operation: r.operation,
      passed: r.passed,
      canonicalJson: canonicalJson(r.output),
      sha256: r.sha256,
    })),
  },
};
process.stdout.write(JSON.stringify(payload));
`;

const tsProc = spawnSync(process.execPath, ['--import', 'tsx', '--input-type=module', '-e', tsEvalCode], {
  cwd: repoRoot,
  encoding: 'utf-8',
  maxBuffer: 20 * 1024 * 1024,
});

if (tsProc.status !== 0) {
  console.error('TypeScript eval execution failed:');
  console.error(tsProc.stderr || tsProc.stdout);
  process.exit(tsProc.status || 1);
}

const tsPayload = JSON.parse(tsProc.stdout);
const { cases, run: tsRun } = tsPayload;

fs.writeFileSync(
  casesPath,
  JSON.stringify({ version: 1, total: cases.length, cases }, null, 2) + '\n',
  'utf-8'
);

fs.writeFileSync(
  tsResultsPath,
  JSON.stringify(tsRun, null, 2) + '\n',
  'utf-8'
);

// 2. Evaluate the exact same canonical cases in Python 3 (stdlib-only)
const pyProc = spawnSync('python', [pythonScriptPath, casesPath], {
  cwd: repoRoot,
  encoding: 'utf-8',
  env: {
    ...process.env,
    PYTHONUTF8: '1',
    PYTHONIOENCODING: 'utf-8',
  },
  maxBuffer: 20 * 1024 * 1024,
});

if (pyProc.error) {
  console.error('Failed to invoke python:', pyProc.error.message);
  process.exit(1);
}

if (!pyProc.stdout.trim()) {
  console.error('Python parity script produced no stdout:');
  console.error(pyProc.stderr);
  process.exit(pyProc.status || 1);
}

const pyRun = JSON.parse(pyProc.stdout);

// 3. Compare EVERY SINGLE case's pass state, canonical JSON (1-byte precision), SHA-256, and bundleSha256
const mismatches = [];

if (tsRun.total !== pyRun.total) {
  mismatches.push(`Total case count mismatch: TS=${tsRun.total}, Python=${pyRun.total}`);
}

let exactMatches = 0;
const count = Math.min(tsRun.results.length, pyRun.results.length);

for (let i = 0; i < count; i++) {
  const tsCase = tsRun.results[i];
  const pyCase = pyRun.results[i];

  if (tsCase.id !== pyCase.id) {
    mismatches.push(`Index ${i} ID mismatch: TS=${tsCase.id}, Python=${pyCase.id}`);
    continue;
  }

  if (!tsCase.passed) {
    mismatches.push(`${tsCase.id}: TS expectCheck failed`);
  }
  if (!pyCase.passed) {
    mismatches.push(`${pyCase.id}: Python expectCheck failed`);
  }

  const jsonEqual = tsCase.canonicalJson === pyCase.canonicalJson;
  const shaEqual = tsCase.sha256 === pyCase.sha256;

  if (jsonEqual && shaEqual) {
    exactMatches += 1;
  } else {
    mismatches.push(
      [
        `${tsCase.id} (${tsCase.operation}) parity mismatch:`,
        `  TS sha256:     ${tsCase.sha256}`,
        `  Python sha256: ${pyCase.sha256}`,
        !jsonEqual ? `  TS json:       ${tsCase.canonicalJson}` : null,
        !jsonEqual ? `  Python json:   ${pyCase.canonicalJson}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    );
  }
}

const bundleMatch = tsRun.bundleSha256 === pyRun.bundleSha256;
if (!bundleMatch) {
  mismatches.push(
    `bundleSha256 mismatch:\n  TS:     ${tsRun.bundleSha256}\n  Python: ${pyRun.bundleSha256}`
  );
}

console.log(`TS: ${tsRun.passed}/${tsRun.total} passed`);
console.log(`Python: ${pyRun.passed}/${pyRun.total} passed`);
console.log(`Parity: ${exactMatches}/${tsRun.total} exact SHA-256 matches`);
console.log(`bundleSha256: ${tsRun.bundleSha256}`);

if (mismatches.length > 0 || tsRun.passed !== tsRun.total || pyRun.passed !== pyRun.total || pyProc.status !== 0) {
  console.error('\nPARITY FAILURE DETAILS:');
  for (const m of mismatches) {
    console.error(`- ${m}`);
  }
  if (pyProc.stderr) {
    console.error('Python stderr:\n' + pyProc.stderr);
  }
  process.exit(1);
}
