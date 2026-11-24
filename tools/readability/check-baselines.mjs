/**
 * Fails if a readability baseline grew or named a new file compared with the
 * same file on the base branch (R01). Also fails if a baseline names a file
 * that is not an older file (`older-files.txt`).
 *
 * Usage: node tools/readability/check-baselines.mjs [base-ref]
 * Default base-ref: origin/main, or HEAD~0 when origin/main is missing.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isOlderFile } from './older-files.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

const BASELINE_FILES = [
  'eslint-suppressions.json',
  'readability-baseline.knip.json',
  'readability-baseline.jscpd.json',
];

function resolveBaseRef(arg) {
  if (arg) {
    return arg;
  }
  try {
    execFileSync('git', ['rev-parse', '--verify', 'origin/main'], {
      cwd: root,
      stdio: 'ignore',
    });
    return 'origin/main';
  } catch {
    return null;
  }
}

function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

function tryReadBaseJson(baseRef, relativePath) {
  if (!baseRef) {
    return null;
  }
  try {
    const raw = execFileSync('git', ['show', `${baseRef}:${relativePath}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

function eslintFileCounts(suppressions) {
  /** @type {Map<string, number>} */
  const totals = new Map();
  for (const [file, rules] of Object.entries(suppressions)) {
    let count = 0;
    for (const entry of Object.values(rules)) {
      count += entry.count ?? 0;
    }
    totals.set(file.replaceAll('\\', '/'), count);
  }
  return totals;
}

function knipFileCounts(baseline) {
  /** @type {Map<string, number>} */
  const totals = new Map();
  const files = baseline.files ?? baseline;
  for (const [file, count] of Object.entries(files)) {
    if (file === 'takenAt' || file === 'date') {
      continue;
    }
    const value = typeof count === 'number' ? count : (count.count ?? 0);
    totals.set(file.replaceAll('\\', '/'), value);
  }
  return totals;
}

function jscpdFileCounts(baseline) {
  /** @type {Map<string, number>} */
  const totals = new Map();
  const clones = baseline.duplicates ?? baseline.clones ?? [];
  for (const clone of clones) {
    for (const side of [clone.firstFile, clone.secondFile, clone.a, clone.b].filter(Boolean)) {
      const name = (side.name ?? side.path ?? side).replaceAll('\\', '/');
      const lines = side.lines ?? clone.lines ?? 1;
      totals.set(name, (totals.get(name) ?? 0) + lines);
    }
  }
  // Fingerprint map form from jscpd --update-baseline
  if (baseline.fingerprints && typeof baseline.fingerprints === 'object') {
    for (const [fp, meta] of Object.entries(baseline.fingerprints)) {
      const files = meta.files ?? meta.sources ?? [];
      for (const file of files) {
        const name = String(file).replaceAll('\\', '/');
        totals.set(name, (totals.get(name) ?? 0) + 1);
      }
      if (files.length === 0) {
        totals.set(`fingerprint:${fp}`, 1);
      }
    }
  }
  if (baseline.counts && typeof baseline.counts === 'object') {
    for (const [file, count] of Object.entries(baseline.counts)) {
      totals.set(file.replaceAll('\\', '/'), count);
    }
  }
  return totals;
}

function compareCounts(label, current, base) {
  const problems = [];
  if (!base) {
    return problems;
  }
  for (const [file, count] of current) {
    const baseCount = base.get(file);
    if (baseCount === undefined) {
      problems.push(`${label}: new file ${file}`);
      continue;
    }
    if (count > baseCount) {
      problems.push(`${label}: ${file} grew from ${baseCount} to ${count}`);
    }
  }
  return problems;
}

function listNewerFiles(label, files) {
  const bad = [];
  for (const file of files) {
    if (file.startsWith('fingerprint:')) {
      continue;
    }
    if (!isOlderFile(file)) {
      bad.push(`${label}: not an older file: ${file}`);
    }
  }
  return bad;
}

const baseRef = resolveBaseRef(process.argv[2]);
const problems = [];

for (const relativePath of BASELINE_FILES) {
  const absolutePath = join(root, relativePath);
  if (!existsSync(absolutePath)) {
    problems.push(`missing baseline file: ${relativePath}`);
    continue;
  }

  const current = readJson(absolutePath);
  const base = tryReadBaseJson(baseRef, relativePath);

  if (relativePath === 'eslint-suppressions.json') {
    const cur = eslintFileCounts(current);
    problems.push(...compareCounts(relativePath, cur, base ? eslintFileCounts(base) : null));
    problems.push(...listNewerFiles(relativePath, cur.keys()));
  } else if (relativePath === 'readability-baseline.knip.json') {
    const cur = knipFileCounts(current);
    problems.push(...compareCounts(relativePath, cur, base ? knipFileCounts(base) : null));
    problems.push(...listNewerFiles(relativePath, cur.keys()));
  } else {
    const cur = jscpdFileCounts(current);
    problems.push(...compareCounts(relativePath, cur, base ? jscpdFileCounts(base) : null));
    problems.push(...listNewerFiles(relativePath, cur.keys()));
  }
}

if (problems.length > 0) {
  for (const problem of problems) {
    console.error(problem);
  }
  process.exit(1);
}

console.log(
  baseRef
    ? `Baselines only shrink vs ${baseRef}; every named file is an older file.`
    : 'Baselines name only older files (no origin/main to compare growth).',
);
