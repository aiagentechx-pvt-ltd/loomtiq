import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { bytesOverBudget, entryFiles, measureBundle } from './check-bundle-budget.mjs';

const builtPage = `
  <link rel="icon" href="/favicon.svg" />
  <script type="module" crossorigin src="/assets/index-1.js"></script>
  <link rel="modulepreload" crossorigin href="/assets/session-2.js">
  <link rel="stylesheet" crossorigin href="/assets/entry-3.css">
`;

test('#160 the entry script, the preloaded modules and the stylesheets count, an icon does not', () => {
  assert.deepEqual(entryFiles(builtPage), [
    '/assets/index-1.js',
    '/assets/session-2.js',
    '/assets/entry-3.css',
  ]);
});

test('#160 a page without an entry script is refused, not measured as empty', () => {
  assert.throws(() => entryFiles('<link rel="stylesheet" href="/a.css">'), /no entry script/);
});

test('#160 the total is the sum of each file gzipped on its own', (context) => {
  const dist = mkdtempSync(join(tmpdir(), 'bundle-budget-'));
  context.after(() => rmSync(dist, { recursive: true }));
  mkdirSync(join(dist, 'assets'));
  writeFileSync(join(dist, 'index.html'), builtPage);
  const sources = {
    'index-1.js': 'start();'.repeat(50),
    'session-2.js': 'session();'.repeat(80),
    'entry-3.css': '.a{color:red}'.repeat(20),
  };
  for (const [name, source] of Object.entries(sources)) {
    writeFileSync(join(dist, 'assets', name), source);
  }

  const expected = Object.values(sources).map((source) => gzipSync(source, { level: 9 }).length);
  const { files, totalGzipBytes } = measureBundle(dist);

  assert.deepEqual(
    files.map((file) => file.gzipBytes),
    expected,
  );
  assert.equal(
    totalGzipBytes,
    expected.reduce((total, size) => total + size, 0),
  );
});

test('#160 a missing web build says which command makes it', () => {
  assert.throws(() => measureBundle('/no/such/build'), /nx run loomtiq-web:build/);
});

test('#160 a bundle at its budget fits, and one byte more does not', () => {
  assert.equal(bytesOverBudget(560_000, 560_000), 0);
  assert.equal(bytesOverBudget(560_001, 560_000), 1);
});
