import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const hook = join(import.meta.dirname, 'pre-commit.mjs');
const rootPackage = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8'),
);

// A throwaway repository with a one-rule ESLint config, so the check runs on known input.
const LINT_CONFIG = "export default [{ rules: { 'no-unused-vars': 'error' } }];\n";
const CLEAN_MODULE = 'export const answer = 42;\n';
const UNUSED_VARIABLE = 'const unused = 1;\nexport const answer = 42;\n';
const BADLY_FORMATTED = 'export const answer   =   42\n';

function git(repo, args) {
  execFileSync('git', args, { cwd: repo, stdio: 'ignore' });
}

function stage(repo, file, text) {
  writeFileSync(join(repo, file), text);
  git(repo, ['add', file]);
}

function runHook(repo) {
  return spawnSync(process.execPath, [hook], { cwd: repo, encoding: 'utf8' });
}

describe('the pre-commit check (#767)', () => {
  let repo;

  before(() => {
    repo = mkdtempSync(join(tmpdir(), 'lq-hook-'));
    git(repo, ['init', '-q']);
    git(repo, ['config', 'user.email', 'hook-test@example.invalid']);
    git(repo, ['config', 'user.name', 'hook test']);
    writeFileSync(join(repo, 'eslint.config.mjs'), LINT_CONFIG);
    writeFileSync(join(repo, '.prettierrc.json'), '{ "singleQuote": true }\n');
    stage(repo, 'kept.mjs', CLEAN_MODULE);
    git(repo, ['commit', '-q', '--no-verify', '-m', 'base']);
  });

  after(() => rmSync(repo, { recursive: true, force: true }));

  it('#767 TC1 a staged file with a lint error stops the commit', () => {
    stage(repo, 'lint-error.mjs', UNUSED_VARIABLE);
    const result = runHook(repo);
    git(repo, ['rm', '-q', '--cached', 'lint-error.mjs']);
    assert.equal(result.status, 1);
    assert.match(result.stdout + result.stderr, /no-unused-vars/);
  });

  it('#767 TC2 a staged file Prettier would change stops the commit', () => {
    stage(repo, 'unformatted.mjs', BADLY_FORMATTED);
    const result = runHook(repo);
    git(repo, ['rm', '-q', '--cached', 'unformatted.mjs']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /prettier --write/);
  });

  it('#767 TC3 clean staged files pass', () => {
    stage(repo, 'clean.mjs', CLEAN_MODULE);
    const result = runHook(repo);
    git(repo, ['rm', '-q', '--cached', 'clean.mjs']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('#767 TC4 a staged deletion and staged markdown are not checked', () => {
    git(repo, ['rm', '-q', '--cached', 'kept.mjs']);
    stage(repo, 'notes.md', '#   not   prettier   clean\n');
    const result = runHook(repo);
    git(repo, ['reset', '-q']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('#767 TC5 the install script succeeds where there is no git repository', () => {
    const plainFolder = mkdtempSync(join(tmpdir(), 'lq-no-git-'));
    try {
      const result = spawnSync(rootPackage.scripts.prepare, {
        cwd: plainFolder,
        shell: true,
        env: { ...process.env, GIT_CEILING_DIRECTORIES: tmpdir() },
      });
      assert.equal(result.status, 0);
    } finally {
      rmSync(plainFolder, { recursive: true, force: true });
    }
  });
});
