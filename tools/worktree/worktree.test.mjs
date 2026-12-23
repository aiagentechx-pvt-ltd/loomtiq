import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { linkedFolders, linkInstall, removeWorktree, unlinkInstall } from './worktree.mjs';

function git(folder, ...args) {
  execFileSync('git', args, { cwd: folder, stdio: 'ignore' });
}

/** A main checkout with an install at the root and in tools/plugin, and a new worktree of it. */
function checkoutWithWorktree(context) {
  const folder = realpathSync(mkdtempSync(join(tmpdir(), 'worktree-')));
  context.after(() => rmSync(folder, { recursive: true }));
  const main = join(folder, 'main');
  const worktree = join(folder, 'task');
  mkdirSync(join(main, 'tools/plugin'), { recursive: true });
  writeFileSync(join(main, '.gitignore'), 'node_modules\n');
  writeFileSync(join(main, 'package.json'), '{}');
  writeFileSync(join(main, 'tools/plugin/package.json'), '{}');
  writeFileSync(join(main, 'pnpm-lock.yaml'), 'lockfileVersion: 1\n');
  git(main, 'init');
  git(main, 'add', '.');
  git(main, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-m', 'start');
  mkdirSync(join(main, 'node_modules/.pnpm'), { recursive: true });
  writeFileSync(join(main, 'node_modules/.pnpm/lock.yaml'), 'lockfileVersion: 1\n');
  mkdirSync(join(main, 'tools/plugin/node_modules'));
  git(main, 'worktree', 'add', worktree);
  return { main, worktree };
}

test('#166 a new worktree gets the install of the root and of each project', (context) => {
  const { main, worktree } = checkoutWithWorktree(context);

  linkInstall(worktree);

  assert.deepEqual(linkedFolders(worktree), ['node_modules', 'tools/plugin/node_modules']);
  assert.equal(realpathSync(join(worktree, 'node_modules')), join(main, 'node_modules'));
});

test('#166 an install made from another lockfile is refused and nothing is linked', (context) => {
  const { worktree } = checkoutWithWorktree(context);
  writeFileSync(join(worktree, 'pnpm-lock.yaml'), 'lockfileVersion: 2\n');

  assert.throws(() => linkInstall(worktree), /does not match/);
  assert.deepEqual(linkedFolders(worktree), []);
});

test('#166 a main checkout without an install is refused', (context) => {
  const { main, worktree } = checkoutWithWorktree(context);
  rmSync(join(main, 'node_modules'), { recursive: true });

  assert.throws(() => linkInstall(worktree), /has no install/);
});

test('#166 a worktree with its own install is left alone', (context) => {
  const { worktree } = checkoutWithWorktree(context);
  mkdirSync(join(worktree, 'node_modules'));

  assert.throws(() => linkInstall(worktree), /already exists/);
  assert.deepEqual(unlinkInstall(worktree), []);
  assert.ok(lstatSync(join(worktree, 'node_modules')).isDirectory());
});

test('#166 a worktree that still has links is not removed', (context) => {
  const { worktree } = checkoutWithWorktree(context);
  linkInstall(worktree);

  assert.throws(() => removeWorktree(worktree), /still links node_modules/);
  assert.ok(existsSync(worktree));
});

test('#166 a link whose package.json was deleted still stops the removal', (context) => {
  const { worktree } = checkoutWithWorktree(context);
  linkInstall(worktree);
  git(worktree, 'rm', 'tools/plugin/package.json');
  unlinkSync(join(worktree, 'node_modules'));

  assert.throws(() => removeWorktree(worktree), /still links tools\/plugin\/node_modules/);
});

test('#166 a project folder that is taken stops the linking before it starts', (context) => {
  const { worktree } = checkoutWithWorktree(context);
  mkdirSync(join(worktree, 'tools/plugin/node_modules'));

  assert.throws(() => linkInstall(worktree), /already exists/);
  assert.deepEqual(linkedFolders(worktree), []);
});

test('#166 removing an unlinked worktree leaves the shared install as it was', (context) => {
  const { main, worktree } = checkoutWithWorktree(context);
  linkInstall(worktree);

  unlinkInstall(worktree);
  removeWorktree(worktree);
  assert.ok(!existsSync(worktree));
  assert.ok(existsSync(join(main, 'node_modules/.pnpm/lock.yaml')));
  assert.ok(existsSync(join(main, 'tools/plugin/node_modules')));
});
