/**
 * The pre-commit check: ESLint and Prettier on the staged files only. Lint mistakes are
 * caught here before CI sees them; formatting is checked only here (CI has no Prettier step).
 * It reads the working-tree copy of each staged file.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const LINTED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
// Markdown is left out: the docs keep long table rows Prettier would rewrap (a follow-up decides).
const FORMATTED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|css|yml|yaml)$/;
// Keeps each command line well under the Windows limit of 32,767 characters.
const FILES_PER_RUN = 50;
// git show buffers the whole file; the default 1 MiB would fail on a large file.
const MAX_FILE_BYTES = 64 * 1024 * 1024;
// A rename or copy entry carries the source path before the staged path.
const WITH_SOURCE = /^[RC]/;

const require = createRequire(import.meta.url);

function failureOf(result) {
  return result.error?.message ?? result.stderr;
}

/**
 * The staged files, each with the path it had before the commit: the same path, the
 * source of a rename or copy (-M even where diff.renames is off), or null when added.
 */
function stagedEntries() {
  const result = spawnSync(
    'git',
    ['diff', '--cached', '-M', '--name-status', '--diff-filter=ACMR', '-z'],
    { encoding: 'utf8', maxBuffer: MAX_FILE_BYTES },
  );
  if (result.status !== 0) {
    throw new Error(`git diff --cached failed: ${failureOf(result)}`);
  }
  const fields = result.stdout.split('\0');
  const entries = [];
  for (let index = 0; index < fields.length && fields[index] !== '';) {
    const status = fields[index];
    if (WITH_SOURCE.test(status)) {
      entries.push({ path: fields[index + 2], earlierPath: fields[index + 1] });
      index += 3;
    } else {
      entries.push({
        path: fields[index + 1],
        earlierPath: status === 'A' ? null : fields[index + 1],
      });
      index += 2;
    }
  }
  return entries.filter((entry) => existsSync(entry.path));
}

function inChunks(files) {
  const chunks = [];
  for (let start = 0; start < files.length; start += FILES_PER_RUN) {
    chunks.push(files.slice(start, start + FILES_PER_RUN));
  }
  return chunks;
}

/** ESLint's own bin file, found through its package.json (its exports hide the bin path). */
function eslintBin() {
  const manifestPath = require.resolve('eslint/package.json');
  const { bin } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  return join(dirname(manifestPath), bin.eslint);
}

/**
 * Runs ESLint with this node (no shell or .cmd shim). It picks up
 * eslint-suppressions.json from the root by itself, as the Nx lint target does.
 */
function lintPassed(files) {
  let passed = true;
  for (const chunk of inChunks(files)) {
    const result = spawnSync(process.execPath, [eslintBin(), '--no-warn-ignored', ...chunk], {
      stdio: 'inherit',
    });
    if (result.error) {
      console.error(`pre-commit: ESLint did not start: ${result.error.message}`);
    }
    if (result.status !== 0) {
      passed = false;
    }
  }
  return passed;
}

/** The parents of this commit: HEAD, and MERGE_HEAD while a merge is being concluded. */
function parentCommits() {
  const merge = spawnSync('git', ['rev-parse', '-q', '--verify', 'MERGE_HEAD'], {
    encoding: 'utf8',
  });
  return merge.status === 0 ? ['HEAD', 'MERGE_HEAD'] : ['HEAD'];
}

/** A file as one parent has it, or null when that parent does not have the path. */
function copyAt(commit, path) {
  const exists = spawnSync('git', ['cat-file', '-e', `${commit}:${path}`]);
  if (exists.status !== 0) {
    return null;
  }
  const result = spawnSync('git', ['show', `${commit}:${path}`], {
    encoding: 'utf8',
    maxBuffer: MAX_FILE_BYTES,
  });
  if (result.status !== 0) {
    throw new Error(`git show ${commit}:${path} failed: ${failureOf(result)}`);
  }
  return result.stdout;
}

/** The copies the commit builds on: the earlier path at HEAD, and the path at MERGE_HEAD. */
function earlierCopies(entry, commits) {
  const copies = commits.map((commit) =>
    copyAt(commit, commit === 'HEAD' ? (entry.earlierPath ?? entry.path) : entry.path),
  );
  return copies.filter((copy) => copy !== null);
}

async function isFormatted(prettier, source, options) {
  try {
    return await prettier.check(source, options);
  } catch (error) {
    console.error(`pre-commit: Prettier could not parse ${options.filepath}: ${error.message}`);
    return false;
  }
}

/**
 * Only new format problems stop a commit. A file that was already unformatted before it
 * (at HEAD under its earlier name, or on the branch being merged in) passes, so a small
 * fix, a move or a merge never forces a reformat of the whole file. A new file, or one
 * that was clean everywhere before, must stay clean.
 */
async function unformattedFiles(entries) {
  const prettier = await import('prettier');
  const commits = parentCommits();
  const unformatted = [];
  for (const entry of entries) {
    const info = await prettier.getFileInfo(entry.path, { ignorePath: '.prettierignore' });
    if (info.ignored || info.inferredParser === null) {
      continue;
    }
    const config = await prettier.resolveConfig(entry.path, { editorconfig: true });
    const options = { ...config, filepath: entry.path };
    if (await isFormatted(prettier, readFileSync(entry.path, 'utf8'), options)) {
      continue;
    }
    let wasClean = true;
    for (const copy of earlierCopies(entry, commits)) {
      wasClean = wasClean && (await isFormatted(prettier, copy, options));
    }
    if (wasClean) {
      unformatted.push(entry.path);
    }
  }
  return unformatted;
}

async function main() {
  const entries = stagedEntries();
  const toLint = entries.map((entry) => entry.path).filter((path) => LINTED.test(path));
  const eslintPassed = toLint.length === 0 || lintPassed(toLint);
  const unformatted = await unformattedFiles(entries.filter((entry) => FORMATTED.test(entry.path)));

  if (eslintPassed && unformatted.length === 0) {
    return 0;
  }
  console.error('\npre-commit: the staged files need fixing before this commit.');
  if (!eslintPassed) {
    console.error(
      '  ESLint (above): pnpm exec eslint --fix <file>, then fix what remains by hand.',
    );
    console.error(
      '  "Suppressions left that do not occur anymore": pnpm exec eslint --prune-suppressions <file>',
    );
  }
  for (const file of unformatted) {
    console.error(`  Prettier: ${file} is not formatted. Run: pnpm exec prettier --write ${file}`);
  }
  console.error(
    'Then stage the fixes and commit again. CI lints too; the format check runs only here.',
  );
  return 1;
}

process.exitCode = await main();
