import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const hook = join(import.meta.dirname, 'pre-push.mjs');
const SECRET_FOUND = /holds a secret/;

/** A token in the shape the rules look for, made here so that this file holds none. */
function fakeToken() {
  return `ghp_${randomBytes(18).toString('hex')}`;
}

describe('the pre-push secret scan', () => {
  let folder;
  let repo;
  // Git sets GIT_DIR and others when these tests run inside a hook; they would point at this clone.
  const env = Object.fromEntries(
    Object.entries({ ...process.env, GIT_CONFIG_GLOBAL: devNull }).filter(
      ([name]) => !['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX'].includes(name),
    ),
  );

  function git(...args) {
    execFileSync('git', args, { cwd: repo, env, stdio: 'ignore' });
  }

  function commit(file, text) {
    writeFileSync(join(repo, file), text);
    git('add', file);
    git('commit', '-q', '-m', file);
  }

  function push(...args) {
    return spawnSync('git', ['push', ...args], { cwd: repo, env, encoding: 'utf8' });
  }

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'lq-push-'));
    repo = join(folder, 'clone');
    mkdirSync(join(repo, 'hooks'), { recursive: true });
    execFileSync('git', ['init', '-q', '--bare', join(folder, 'remote.git')], { env });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'hook-test@example.invalid');
    git('config', 'user.name', 'hook test');
    git('remote', 'add', 'origin', join(folder, 'remote.git'));
    commit('readme.txt', 'first\n');
    git('push', '-q', 'origin', 'main');
    const hookFile = join(repo, 'hooks', 'pre-push');
    writeFileSync(hookFile, `#!/bin/sh\nexec "${process.execPath}" "${hook}" "$@"\n`);
    chmodSync(hookFile, 0o755);
    git('config', 'core.hooksPath', 'hooks');
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('#164 TC1 a commit with a secret is refused, and the secret is not printed', () => {
    const token = fakeToken();
    commit('settings.txt', `token = "${token}"\n`);
    const result = push('origin', 'main');
    assert.equal(result.status, 1);
    assert.match(result.stderr, SECRET_FOUND);
    assert.ok(!(result.stdout + result.stderr).includes(token));
  });

  it('#164 TC1 a secret on a new branch, or deleted again by a later commit, is refused', () => {
    git('checkout', '-q', '-b', 'feature');
    commit('settings.txt', `token = "${fakeToken()}"\n`);
    commit('settings.txt', 'token = ""\n');
    assert.match(push('origin', 'feature').stderr, SECRET_FOUND);
  });

  it('#164 TC1 a secret typed while a merge conflict is solved is refused', () => {
    git('checkout', '-q', '-b', 'other');
    commit('readme.txt', 'theirs\n');
    git('checkout', '-q', 'main');
    commit('readme.txt', 'ours\n');
    spawnSync('git', ['merge', 'other'], { cwd: repo, env });
    commit('readme.txt', `token = "${fakeToken()}"\n`);
    assert.match(push('origin', 'main').stderr, SECRET_FOUND);
  });

  it('#164 TC2 commits without a secret, a tag, and a deleted branch are pushed', () => {
    commit('notes.txt', 'nothing to hide\n');
    git('tag', '-a', 'v1', '-m', 'first version');
    for (const refs of [['main', 'v1'], ['main:short-lived'], ['--delete', 'short-lived']]) {
      const result = push('origin', ...refs);
      assert.equal(result.status, 0, result.stderr);
    }
  });

  it('#164 TC3 only the commits the remote does not have are scanned', () => {
    commit('old.txt', `token = "${fakeToken()}"\n`);
    git('push', '-q', '--no-verify', 'origin', 'main');
    git('checkout', '-q', '-b', 'feature');
    commit('notes.txt', 'nothing to hide\n');
    for (const remote of ['origin', join(folder, 'remote.git')]) {
      const result = push(remote, 'feature');
      assert.equal(result.status, 0, result.stderr);
      commit('notes.txt', `pushed to ${remote}\n`);
    }
  });
});
