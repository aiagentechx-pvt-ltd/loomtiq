/**
 * Runs knip and jscpd and fails if findings exceed the committed baselines
 * (new files or higher counts). Used by CI next to readability:check.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOlderFile } from './older-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function run(command, args) {
  return spawnSync(command, args, {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
}

function loadJson(relativePath) {
  return JSON.parse(readFileSync(join(root, relativePath), 'utf8'));
}

const problems = [];

// --- knip ---
const knipBaseline = loadJson('readability-baseline.knip.json');
const knipBaseFiles = knipBaseline.files ?? {};
const knipOutPath = join(root, 'tools/readability/.knip-raw.json');
const knipRun = run('pnpm', [
  'exec',
  'knip',
  '--reporter',
  'json',
  '--no-progress',
  '--output-file',
  knipOutPath,
]);
let knipJson = { issues: [] };
if (existsSync(knipOutPath)) {
  try {
    knipJson = JSON.parse(readFileSync(knipOutPath, 'utf8'));
  } catch {
    problems.push('knip: could not parse JSON output');
  }
} else {
  problems.push('knip: no output file');
}

const knipCurrent = {};
function bump(map, filePath, amount = 1) {
  const normalized = filePath.replaceAll('\\', '/');
  map[normalized] = (map[normalized] ?? 0) + amount;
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
    bump(knipCurrent, file, count);
  }
}

for (const [file, count] of Object.entries(knipCurrent)) {
  if (!isOlderFile(file)) {
    // A newer file must have no finding.
    problems.push(`knip: finding in a newer file: ${file}`);
    continue;
  }
  const allowed = knipBaseFiles[file] ?? 0;
  if (count > allowed) {
    problems.push(`knip: ${file} has ${count} findings (baseline ${allowed})`);
  }
}

// --- jscpd ---
const jscpdBaseline = loadJson('readability-baseline.jscpd.json');
const baselineCloneCount = (jscpdBaseline.duplicates ?? []).length;
mkdirSync(join(root, '.jscpd-report'), { recursive: true });
const jscpdRun = run('pnpm', [
  'exec',
  'jscpd',
  '.',
  '--reporters',
  'json',
  '--output',
  '.jscpd-report',
]);
const reportPath = join(root, '.jscpd-report', 'jscpd-report.json');
let duplicates = [];
if (existsSync(reportPath)) {
  duplicates = JSON.parse(readFileSync(reportPath, 'utf8')).duplicates ?? [];
}

const olderFileDuplicates = duplicates.filter((clone) => {
  const first = (clone.firstFile?.name ?? '').replaceAll('\\', '/');
  const second = (clone.secondFile?.name ?? '').replaceAll('\\', '/');
  return isOlderFile(first) && isOlderFile(second);
});

// Both sides newer: new duplication. A clone between an older file and a newer
// one is allowed until the older file is fixed.
const newerFileDuplicates = duplicates.filter((clone) => {
  const first = (clone.firstFile?.name ?? '').replaceAll('\\', '/');
  const second = (clone.secondFile?.name ?? '').replaceAll('\\', '/');
  return !isOlderFile(first) && !isOlderFile(second);
});

if (newerFileDuplicates.length > 0) {
  problems.push(`jscpd: ${newerFileDuplicates.length} clone(s) between newer files`);
}
if (olderFileDuplicates.length > baselineCloneCount) {
  problems.push(
    `jscpd: ${olderFileDuplicates.length} older-file clones (baseline ${baselineCloneCount})`,
  );
}

// Keep a machine-readable last run for debugging (not a baseline).
writeFileSync(
  join(root, 'tools/readability/last-knip-jscpd.json'),
  `${JSON.stringify(
    {
      knipFindings: Object.keys(knipCurrent).length,
      jscpdClones: duplicates.length,
      olderFileClones: olderFileDuplicates.length,
    },
    null,
    2,
  )}\n`,
);

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exit(1);
}

console.log(
  `knip and jscpd within baseline (knip files touched: ${Object.keys(knipCurrent).length}; jscpd clones: ${olderFileDuplicates.length}).`,
);
// Silence unused when knip exits non-zero but we still parsed findings.
void jscpdRun.status;
void knipRun.status;
