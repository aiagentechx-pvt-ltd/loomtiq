/**
 * Re-takes the three readability baselines (R01). Owner only: never re-take a
 * baseline to make a check pass (AGENTS.md rule 10). Fix the code, then prune.
 *
 * Writes:
 * - eslint-suppressions.json
 * - readability-baseline.knip.json
 * - readability-baseline.jscpd.json
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOlderFile } from './older-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const takenAt = new Date().toISOString().slice(0, 10);

function run(command, args, opts = {}) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    ...opts,
  });
  if (result.status !== 0 && !opts.allowFailure) {
    console.error(result.stdout);
    console.error(result.stderr);
    throw new Error(`${command} ${args.join(' ')} failed with ${result.status}`);
  }
  return result;
}

function keepOlderFiles(suppressions) {
  const kept = {};
  for (const [file, rules] of Object.entries(suppressions)) {
    const normalized = file.replaceAll('\\', '/');
    if (!isOlderFile(normalized)) {
      console.log(`eslint baseline: skip newer file ${normalized}`);
      continue;
    }
    kept[normalized] = rules;
  }
  return kept;
}

console.log(`Taking readability baselines (${takenAt})…`);

const suppressionsPath = join(root, 'eslint-suppressions.json');
if (existsSync(suppressionsPath)) {
  rmSync(suppressionsPath);
}

// One workspace-wide suppress-all so paths are root-relative.
run(
  'pnpm',
  [
    'exec',
    'eslint',
    '.',
    '--suppress-all',
    '--suppressions-location=eslint-suppressions.json',
  ],
  { allowFailure: true },
);

if (!existsSync(suppressionsPath)) {
  writeFileSync(suppressionsPath, '{}\n');
}

const rawSuppressions = JSON.parse(readFileSync(suppressionsPath, 'utf8'));
const olderFileSuppressions = keepOlderFiles(rawSuppressions);
writeFileSync(suppressionsPath, `${JSON.stringify(olderFileSuppressions, null, 2)}\n`);

// Knip 6: --reporter json writes { issues: [{ file, exports, files, ... }] }.
const knipOutPath = join(root, 'tools/readability/.knip-raw.json');
run(
  'pnpm',
  [
    'exec',
    'knip',
    '--reporter',
    'json',
    '--no-progress',
    '--output-file',
    knipOutPath,
  ],
  { allowFailure: true },
);
let knipJson = { issues: [] };
if (existsSync(knipOutPath)) {
  knipJson = JSON.parse(readFileSync(knipOutPath, 'utf8'));
}

const knipFiles = {};
function bumpKnip(filePath, amount = 1) {
  const normalized = filePath.replaceAll('\\', '/');
  if (!isOlderFile(normalized)) {
    return;
  }
  knipFiles[normalized] = (knipFiles[normalized] ?? 0) + amount;
}

const knipIssueKeys = [
  'files',
  'dependencies',
  'devDependencies',
  'unlisted',
  'exports',
  'types',
  'duplicates',
  'enumMembers',
  'namespaceMembers',
  'binaries',
  'unresolved',
  'optionalPeerDependencies',
  'subpaths',
  'catalog',
  'catalogReferences',
];
for (const issue of knipJson.issues ?? []) {
  const file = issue.file;
  if (typeof file !== 'string') {
    continue;
  }
  let count = 0;
  for (const key of knipIssueKeys) {
    const entries = issue[key];
    if (Array.isArray(entries)) {
      count += entries.length;
    }
  }
  if (count > 0) {
    bumpKnip(file, count);
  }
}

writeFileSync(
  join(root, 'readability-baseline.knip.json'),
  `${JSON.stringify({ takenAt, files: knipFiles }, null, 2)}\n`,
);

// jscpd: JSON report, then keep clones that only involve older files.
const reportDir = join(root, '.jscpd-report');
mkdirSync(reportDir, { recursive: true });
run(
  'pnpm',
  ['exec', 'jscpd', '.', '--reporters', 'json', '--output', '.jscpd-report'],
  { allowFailure: true },
);

const reportPath = join(reportDir, 'jscpd-report.json');
let report = { duplicates: [] };
if (existsSync(reportPath)) {
  report = JSON.parse(readFileSync(reportPath, 'utf8'));
}

const duplicates = (report.duplicates ?? []).filter((clone) => {
  const first = (clone.firstFile?.name ?? '').replaceAll('\\', '/');
  const second = (clone.secondFile?.name ?? '').replaceAll('\\', '/');
  return isOlderFile(first) && isOlderFile(second);
});

writeFileSync(
  join(root, 'readability-baseline.jscpd.json'),
  `${JSON.stringify({ takenAt, duplicates }, null, 2)}\n`,
);

// Totals by rule, kept in baseline-totals.json
const ruleTotals = {};
for (const rules of Object.values(olderFileSuppressions)) {
  for (const [rule, entry] of Object.entries(rules)) {
    ruleTotals[rule] = (ruleTotals[rule] ?? 0) + (entry.count ?? 0);
  }
}
writeFileSync(
  join(root, 'tools/readability/baseline-totals.json'),
  `${JSON.stringify({ takenAt, eslintByRule: ruleTotals, knipFiles: Object.keys(knipFiles).length, jscpdClones: duplicates.length }, null, 2)}\n`,
);

console.log('Baselines written.');
console.log(JSON.stringify(ruleTotals, null, 2));
console.log(`knip files: ${Object.keys(knipFiles).length}; jscpd clones: ${duplicates.length}`);
