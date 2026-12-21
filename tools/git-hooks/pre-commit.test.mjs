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
    stage(repo, 'removed.mjs', CLEAN_MODULE);
    stage(repo, 'legacy.mjs', BADLY_FORMATTED);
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
    // The working copy left behind has a lint error, so only the deletion filter keeps it out.
    writeFileSync(join(repo, 'removed.mjs'), UNUSED_VARIABLE);
    git(repo, ['rm', '-q', '--cached', 'removed.mjs']);
    stage(repo, 'notes.md', '#   not   prettier   clean\n');
    const result = runHook(repo);
    git(repo, ['reset', '-q']);
    writeFileSync(join(repo, 'removed.mjs'), CLEAN_MODULE);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('#767 TC6 a change to a file that was already unformatted at HEAD passes', () => {
    stage(repo, 'legacy.mjs', `${BADLY_FORMATTED}export const more   =   1\n`);
    const result = runHook(repo);
    git(repo, ['reset', '-q']);
    git(repo, ['checkout', '-q', '--', 'legacy.mjs']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('#767 TC8 a moved file that was already unformatted passes', () => {
    git(repo, ['mv', 'legacy.mjs', 'moved.mjs']);
    const result = runHook(repo);
    git(repo, ['mv', 'moved.mjs', 'legacy.mjs']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('#767 TC9 a file that was formatted at HEAD must stay formatted', () => {
    stage(repo, 'kept.mjs', BADLY_FORMATTED);
    const result = runHook(repo);
    git(repo, ['reset', '-q']);
    git(repo, ['checkout', '-q', '--', 'kept.mjs']);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /kept\.mjs is not formatted/);
  });

  it('#767 TC10 concluding a conflicted merge passes an unformatted file the other branch brought', () => {
    stage(repo, 'shared.txt', 'base\n');
    git(repo, ['commit', '-q', '--no-verify', '-m', 'shared']);
    git(repo, ['checkout', '-q', '-b', 'other']);
    stage(repo, 'shared.txt', 'theirs\n');
    stage(repo, 'theirs.mjs', BADLY_FORMATTED);
    git(repo, ['commit', '-q', '--no-verify', '-m', 'other side']);
    git(repo, ['checkout', '-q', '-']);
    stage(repo, 'shared.txt', 'ours\n');
    git(repo, ['commit', '-q', '--no-verify', '-m', 'our side']);
    spawnSync('git', ['merge', 'other'], { cwd: repo });
    stage(repo, 'shared.txt', 'resolved\n');
    const result = runHook(repo);
    git(repo, ['merge', '--abort']);
    assert.equal(result.status, 0, result.stdout + result.stderr);
  });

  it('#767 TC7 the install script points git at .githooks', () => {
    const result = spawnSync(rootPackage.scripts.prepare, { cwd: repo, shell: true });
    const hooksPath = execFileSync('git', ['config', '--local', 'core.hooksPath'], {
      cwd: repo,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0);
    assert.equal(hooksPath.trim(), '.githooks');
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
