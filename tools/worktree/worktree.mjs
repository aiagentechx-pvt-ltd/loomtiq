// Lets a new worktree use the install of the main checkout instead of running `pnpm install`.
//   pnpm worktree:link            in the new worktree: link the node_modules folders
//   pnpm worktree:unlink          in that worktree: remove those links
//   pnpm worktree:remove <path>   remove a worktree, refused while it still has links
// `worktree:link` runs before the worktree has an install, so this file uses Node only.
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  symlinkSync,
  unlinkSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const INSTALLED_LOCKFILE = 'node_modules/.pnpm/lock.yaml';

function git(folder, ...args) {
  const result = spawnSync('git', args, { cwd: folder, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.error?.message ?? result.stderr}`);
  }
  return result.stdout;
}

/** The main checkout of a worktree: git always lists it first. */
function mainCheckoutOf(worktree) {
  const [firstLine] = git(worktree, 'worktree', 'list', '--porcelain').split('\n');
  return resolve(firstLine.replace(/^worktree /, ''));
}

/** Where a checkout may have a node_modules folder: the root, and beside each package.json. */
function installFolders(checkout) {
  return git(checkout, 'ls-files', '-z', '--', 'package.json', '**/package.json')
    .split('\0')
    .filter((manifest) => manifest !== '')
    .map((manifest) => join(dirname(manifest), 'node_modules'));
}

/**
 * The node_modules folders of a worktree that are links into another install. It looks in every
 * folder: a link stays behind when its package.json is moved or deleted after linking.
 */
export function linkedFolders(worktree, folder = '') {
  return readdirSync(join(worktree, folder), { withFileTypes: true }).flatMap((entry) => {
    const path = join(folder, entry.name);
    if (entry.name === 'node_modules') {
      return entry.isSymbolicLink() ? [path] : [];
    }
    return entry.isDirectory() ? linkedFolders(worktree, path) : [];
  });
}

/** Whether something is at the path. A link counts, even one whose target is gone. */
function isTaken(path) {
  return lstatSync(path, { throwIfNoEntry: false }) !== undefined;
}

function assertSameLockfile(worktree, mainCheckout) {
  const installed = join(mainCheckout, INSTALLED_LOCKFILE);
  if (!existsSync(installed)) {
    throw new Error(`${mainCheckout} has no install. Run pnpm install there first.`);
  }
  const wanted = join(worktree, 'pnpm-lock.yaml');
  if (!readFileSync(installed).equals(readFileSync(wanted))) {
    throw new Error(
      `The install in ${mainCheckout} does not match ${wanted}. Run pnpm install in this worktree instead.`,
    );
  }
}

/** Links every node_modules folder of the main checkout into the worktree, and returns them. */
export function linkInstall(worktree) {
  const mainCheckout = mainCheckoutOf(worktree);
  const folders = installFolders(worktree);
  const taken = folders.find((folder) => isTaken(join(worktree, folder)));
  if (taken !== undefined) {
    throw new Error(
      `${join(worktree, taken)} already exists. Nothing was linked. If it is a link, run pnpm worktree:unlink first.`,
    );
  }
  assertSameLockfile(worktree, mainCheckout);
  const installed = folders.filter((folder) => existsSync(join(mainCheckout, folder)));
  for (const folder of installed) {
    // On Windows a junction needs no administrator rights. Other systems ignore the type.
    symlinkSync(join(mainCheckout, folder), join(worktree, folder), 'junction');
  }
  return installed;
}

/** Removes the links of a worktree and returns them. A real node_modules folder stays. */
export function unlinkInstall(worktree) {
  const folders = linkedFolders(worktree);
  for (const folder of folders) {
    unlinkSync(join(worktree, folder));
  }
  return folders;
}

/** Removes a worktree, but never one with links: deleting through one empties the shared install. */
export function removeWorktree(worktree) {
  const folders = linkedFolders(worktree);
  if (folders.length > 0) {
    throw new Error(
      `${worktree} still links ${folders.join(', ')}. Run pnpm worktree:unlink in it first.`,
    );
  }
  git(mainCheckoutOf(worktree), 'worktree', 'remove', worktree);
}

function runCommand([command, path]) {
  const here = join(dirname(fileURLToPath(import.meta.url)), '../..');
  if (command === 'link') {
    return `Linked ${linkInstall(here).join(', ')}. Do not run pnpm install here: it would change the shared install.`;
  }
  if (command === 'unlink') {
    return `Removed ${unlinkInstall(here).length} link(s).`;
  }
  if (command === 'remove' && path !== undefined) {
    removeWorktree(resolve(path));
    return `Removed the worktree ${path}.`;
  }
  throw new Error('Use: pnpm worktree:link, pnpm worktree:unlink or pnpm worktree:remove <path>');
}

// The real path: started through a linked folder, the plain one would never match, and the
// command would end without doing anything.
if (process.argv[1] && fileURLToPath(import.meta.url) === realpathSync(process.argv[1])) {
  try {
    console.log(runCommand(process.argv.slice(2)));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
