/**
 * The pre-push check: gitleaks on the commits the remote does not have yet, so a secret is found
 * before it leaves the machine. CI scans every pull request too. Git calls it with the remote's name and URL, and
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
/**
 * git log as gitleaks reads it, whatever the developer's own log and diff settings are: with other
 * colours or path prefixes it finds no files and reports nothing. Without --diff-merges, git log hides what was
 * typed while a merge conflict was solved.
 */
const LOG_FORMAT =
  '--no-color --pretty=medium --root --no-textconv --src-prefix=a/ --dst-prefix=b/ --diff-merges=remerge';
const CONFIG = join(import.meta.dirname, '..', '..', '.gitleaks.toml');

function git(args) {
  return spawnSync('git', args, { encoding: 'utf8' });
}

/** The commit an id stands for (a tag is followed), or null when this clone does not have it. */
function commitOf(id) {
  const result = git(['rev-parse', '-q', '--verify', `${id}^{commit}`]);
  return result.status === 0 ? result.stdout.trim() : null;
}

/** The remotes that stand for the push target: the named one, or for a push to a URL those with that URL. */
function targetRemotes(name, url) {
  const remotes = git(['remote']).stdout.split('\n').filter(Boolean);
  return remotes.includes(name)
    ? [name]
    : remotes.filter((remote) => git(['remote', 'get-url', remote]).stdout.trim() === url);
}

/** The git log arguments that select the commits of a pushed ref that the target does not have. */
function newCommitRange({ localCommit, remoteId, remotes }) {
  const remoteCommit = NO_COMMIT.test(remoteId) ? null : commitOf(remoteId);
  return [
    localCommit,
    '--not',
    ...remotes.map((remote) => `--remotes=${remote}`),
    ...(remoteCommit ? [remoteCommit] : []),
  ];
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
      `--log-opts=${LOG_FORMAT} ${range.join(' ')}`,
      '.',
    ],
    { stdio: 'inherit' },
  );
  if (result.status !== 0 && result.status !== FOUND_SECRET) {
    throw new Error(`gitleaks did not finish: ${result.error?.message ?? 'see its message above'}`);
  }
  return result.status === 0;
}

function pushedRanges(remotes) {
  const lines = readFileSync(STDIN, 'utf8').split('\n').filter(Boolean);
  const ranges = [];
  for (const line of lines) {
    // From the right: a local ref can hold spaces, such as HEAD@{1 day ago}.
    const [remoteId, , localId, ...localRef] = line.split(' ').reverse();
    if (NO_COMMIT.test(localId)) {
      continue;
    }
    const localCommit = commitOf(localId);
    if (!localCommit) {
      throw new Error(`${localRef.reverse().join(' ')} (${localId}) is not a commit`);
    }
    ranges.push(newCommitRange({ localCommit, remoteId, remotes }));
  }
  return ranges.filter(hasCommits);
}

function main() {
  // A push sends the original commits, so read those and not their local replacements.
  process.env.GIT_NO_REPLACE_OBJECTS = '1';
  const [, , remoteName, remoteUrl] = process.argv;
  const ranges = pushedRanges(targetRemotes(remoteName, remoteUrl));
  if (ranges.length === 0) {
    return 0;
  }
  const program = gitleaksProgram();
  // Every range is scanned, so one push reports all its findings.
  const scanResults = ranges.map((range) => isClean(program, range));
  if (scanResults.every(Boolean)) {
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
      'Nothing was pushed. "git push --no-verify" skips the scan; CI scans when a pull request is open.',
  );
  process.exitCode = 1;
}
