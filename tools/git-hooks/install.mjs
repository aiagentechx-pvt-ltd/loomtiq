/**
 * Points git at .githooks, unless the developer already has a hooks path of their own.
 * `pnpm install` runs it (the prepare script). The IAM image copies this file alone, so it imports
 * only Node's own modules. Without git, or outside a repository, it does nothing.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const HOOKS_FOLDER = '.githooks';

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8' });
}

function main() {
  const topLevel = git(['rev-parse', '--show-toplevel']);
  if (topLevel.status !== 0) {
    return;
  }
  const root = topLevel.stdout.trim();
  const current = (git(['config', '--get', 'core.hooksPath']).stdout ?? '').trim();
  if (current === '') {
    const result = git(['config', '--local', 'core.hooksPath', HOOKS_FOLDER]);
    if (result.status !== 0) {
      console.warn(`The git hooks are not installed: ${result.stderr.trim()}`);
    }
    return;
  }
  if (resolve(root, current) !== resolve(root, HOOKS_FOLDER)) {
    console.warn(
      `The git hooks of this repository are off: core.hooksPath is ${current}, and it stays. ` +
        `To turn them on: git config core.hooksPath ${HOOKS_FOLDER}`,
    );
  }
}

main();
