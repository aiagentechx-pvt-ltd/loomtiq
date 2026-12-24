import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { testGitEnv } from './test-git-env.mjs';

const hook = join(import.meta.dirname, 'pre-push.mjs');
const SECRET_FOUND = /holds a secret/;

/** A token in the shape the rules look for, made here so that this file holds none. */
function fakeToken() {
  return `ghp_${randomBytes(18).toString('hex')}`;
}

describe('the pre-push secret scan', () => {
  let folder;
  let repo;
  const env = testGitEnv();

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

  it('#164 TC1 the git settings of the developer do not hide a secret', () => {
    git('config', 'color.ui', 'always');
    git('config', 'diff.noprefix', 'true');
    git('config', 'format.pretty', 'oneline');
    git('config', 'log.showRoot', 'false');
    git('checkout', '-q', '--orphan', 'fresh');
    commit('settings.txt', `token = "${fakeToken()}"\n`);
    assert.match(push('origin', 'fresh').stderr, SECRET_FOUND);
  });

  it('#164 TC1 a source with spaces in its name is scanned', () => {
    commit('settings.txt', `token = "${fakeToken()}"\n`);
    assert.match(push('origin', 'HEAD@{0 days ago}:refs/heads/dated').stderr, SECRET_FOUND);
  });

  it('#164 TC1 a tag on a file, which cannot be scanned, is refused', () => {
    const blob = execFileSync('git', ['rev-parse', 'HEAD:readme.txt'], { cwd: repo, env });
    git('tag', 'loose-file', blob.toString().trim());
    const result = push('origin', 'loose-file');
    assert.equal(result.status, 1);
    assert.match(result.stderr, /refs\/tags\/loose-file .* is not a commit/);
  });

  describe('with a secret that is on the remote already', () => {
    beforeEach(() => {
      git('checkout', '-q', '-b', 'feature');
      commit('notes.txt', 'nothing to hide\n');
      git('push', '-q', 'origin', 'feature');
      git('checkout', '-q', 'main');
      commit('old.txt', `token = "${fakeToken()}"\n`);
      git('push', '-q', '--no-verify', 'origin', 'main');
    });

    it('#164 TC3 a new branch from there is pushed', () => {
      git('checkout', '-q', '-b', 'later');
      commit('more.txt', 'nothing to hide\n');
      const result = push('origin', 'later');
      assert.equal(result.status, 0, result.stderr);
    });

    it('#164 TC3 a pushed branch that merges it in is pushed again', () => {
      git('checkout', '-q', 'feature');
      git('merge', '-q', '--no-edit', 'main');
      const result = push('origin', 'feature');
      assert.equal(result.status, 0, result.stderr);
    });

    it('#164 TC3 a new branch is pushed to the URL of that remote', () => {
      git('checkout', '-q', '-b', 'later');
      const result = push(join(folder, 'remote.git'), 'later');
      assert.equal(result.status, 0, result.stderr);
    });

    it('#164 TC3 the same commits are refused at a remote that does not have them', () => {
      const otherRemote = join(folder, 'other.git');
      execFileSync('git', ['init', '-q', '--bare', otherRemote], { env });
      assert.match(push(otherRemote, 'main').stderr, SECRET_FOUND);
    });
  });
});
