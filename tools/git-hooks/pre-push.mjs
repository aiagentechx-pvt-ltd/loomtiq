/**
 * The pre-push check: gitleaks on the commits the remote does not have yet, so a secret is found
 * before it leaves the machine. CI scans again. Git calls it with the remote's name and URL, and
 * writes one line per pushed ref: <local ref> <local commit> <remote ref> <remote commit>.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gitleaksProgram } from '../gitleaks/gitleaks.mjs';

const STDIN = 0;
/** Git writes a commit id of zeros for "none": a deleted local ref, or a new remote one. */
const NO_COMMIT = /^0+$/;
/** gitleaks ends with 1 when it could not scan, so a finding gets a code of its own. */
const FOUND_SECRET = 3;
const CONFIG = join(import.meta.dirname, '..', '..', '.gitleaks.toml');

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8' });
}

/** The commit an id stands for (a tag is followed), or null when this clone does not have it. */
function commitOf(id) {
  const result = git(['rev-parse', '-q', '--verify', `${id}^{commit}`]);
  return result.status === 0 ? result.stdout.trim() : null;
}

/** The git log arguments that select the commits of a pushed ref that the remote does not have. */
function newCommits({ localCommit, remoteId, remoteName }) {
  const remoteCommit = NO_COMMIT.test(remoteId) ? null : commitOf(remoteId);
  if (remoteCommit) {
    return [`${remoteCommit}..${localCommit}`];
  }
  // A push to a URL has no remote of its own, so every known remote branch counts.
  const isRemote = git(['remote']).stdout.split('\n').includes(remoteName);
  return [localCommit, '--not', isRemote ? `--remotes=${remoteName}` : '--remotes'];
}

function hasCommits(range) {
  const result = git(['rev-list', '--max-count=1', ...range]);
  if (result.status !== 0) {
    throw new Error(`git rev-list ${range.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return result.stdout !== '';
}

/** True when the commits hold no secret. It throws when they could not be scanned. */
function isClean(program, range) {
  const result = spawnSync(
    program,
    [
      'git',
      '--config',
      CONFIG,
      '--no-banner',
      '--redact',
      '--verbose',
      '--exit-code',
      String(FOUND_SECRET),
      // Without --diff-merges, git log hides what was typed while a merge conflict was solved.
      `--log-opts=--diff-merges=remerge ${range.join(' ')}`,
      '.',
    ],
    { stdio: 'inherit' },
  );
  if (result.status !== 0 && result.status !== FOUND_SECRET) {
    throw new Error(`gitleaks did not finish: ${result.error?.message ?? 'see its message above'}`);
  }
  return result.status === 0;
}

function pushedRanges(remoteName) {
  const lines = readFileSync(STDIN, 'utf8').split('\n').filter(Boolean);
  const ranges = [];
  for (const line of lines) {
    const [, localId, , remoteId] = line.split(' ');
    const localCommit = NO_COMMIT.test(localId) ? null : commitOf(localId);
    if (localCommit) {
      ranges.push(newCommits({ localCommit, remoteId, remoteName }));
    }
  }
  return ranges.filter(hasCommits);
}

function main() {
  const ranges = pushedRanges(process.argv[2]);
  if (ranges.length === 0) {
    return 0;
  }
  const program = gitleaksProgram();
  const clean = ranges.map((range) => isClean(program, range));
  if (clean.every(Boolean)) {
    return 0;
  }
  console.error(
    '\npre-push: a commit you are pushing holds a secret (above). Nothing was pushed.\n' +
      'Take it out of the commit itself, not in a new one: git commit --amend, or git rebase.\n' +
      'If it is not a secret, see the notes at the top of .gitleaks.toml.',
  );
  return 1;
}

try {
  process.exitCode = main();
} catch (error) {
  console.error(
    `\npre-push: the secret scan could not run: ${error.message}\n` +
      'Nothing was pushed. "git push --no-verify" skips the scan; CI still runs it.',
  );
  process.exitCode = 1;
}
