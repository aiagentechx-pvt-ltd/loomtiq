/** Prints every baseline path that is not an older file. Must print nothing. */
import { readFileSync } from 'node:fs';
import { isOlderFile } from './older-files.mjs';

const problems = [];

const eslint = JSON.parse(readFileSync('eslint-suppressions.json', 'utf8'));
for (const file of Object.keys(eslint)) {
  if (!isOlderFile(file)) {
    problems.push(`eslint ${file}`);
  }
}

const knip = JSON.parse(readFileSync('readability-baseline.knip.json', 'utf8'));
for (const file of Object.keys(knip.files ?? {})) {
  if (!isOlderFile(file)) {
    problems.push(`knip ${file}`);
  }
}

const jscpd = JSON.parse(readFileSync('readability-baseline.jscpd.json', 'utf8'));
for (const clone of jscpd.duplicates ?? []) {
  for (const side of [clone.firstFile?.name, clone.secondFile?.name].filter(Boolean)) {
    const file = String(side).replace(/\\/g, '/');
    if (!isOlderFile(file)) {
      problems.push(`jscpd ${file}`);
    }
  }
}

for (const problem of problems) {
  console.log(problem);
}
process.exit(problems.length > 0 ? 1 : 0);
