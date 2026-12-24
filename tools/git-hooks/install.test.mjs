import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import assert from 'node:assert/strict';

const installScript = join(import.meta.dirname, 'install.mjs');
const rootPackage = JSON.parse(
  readFileSync(join(import.meta.dirname, '..', '..', 'package.json'), 'utf8'),
);

describe('the script that installs the git hooks', () => {
  let folder;
  // The developer's own global git config must not decide the outcome.
  const env = { ...process.env, GIT_CONFIG_GLOBAL: devNull, GIT_CEILING_DIRECTORIES: tmpdir() };

  function git(args) {
    return execFileSync('git', args, { cwd: folder, env, encoding: 'utf8' }).trim();
  }

  function install() {
    return spawnSync(process.execPath, [installScript], { cwd: folder, env, encoding: 'utf8' });
  }

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'lq-install-'));
  });

  afterEach(() => rmSync(folder, { recursive: true, force: true }));

  it('#767 TC7 the prepare script points git at .githooks', () => {
    git(['init', '-q']);
    assert.equal(rootPackage.scripts.prepare, 'node tools/git-hooks/install.mjs');
    assert.equal(install().status, 0);
    assert.equal(git(['config', '--local', 'core.hooksPath']), '.githooks');
  });

  it('#767 TC5 it succeeds where there is no git repository', () => {
    assert.equal(install().status, 0);
  });

  it("#164 TC5 a developer's own hooks path stays, and the output says so", () => {
    git(['init', '-q']);
    git(['config', 'core.hooksPath', '/my/hooks']);
    const result = install();
    assert.equal(result.status, 0);
    assert.equal(git(['config', 'core.hooksPath']), '/my/hooks');
    assert.match(result.stderr, /core\.hooksPath is \/my\/hooks, and it stays/);
  });

  it('#164 TC5 a second install says nothing', () => {
    git(['init', '-q']);
    install();
    assert.equal(install().stderr, '');
  });
});
