/**
 * The pre-commit check: ESLint and Prettier on the staged files only, so a lint
 * or format mistake is caught before the commit instead of in CI.
 * It reads the working-tree copy of each staged file.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const LINTED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
// Markdown is left out: several docs are not Prettier-clean yet.
const FORMATTED = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|json|css|yml|yaml)$/;
// Keeps each command line well under the Windows limit of 32,767 characters.
const FILES_PER_RUN = 50;

const require = createRequire(import.meta.url);

function failureOf(result) {
  return result.error?.message ?? result.stderr;
}

function stagedFiles() {
  const result = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`git diff --cached failed: ${failureOf(result)}`);
  }
  return result.stdout.split('\0').filter((file) => file !== '' && existsSync(file));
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

/** The file as it is at HEAD, or null when the commit adds it. */
function headCopyOf(file) {
  const result = spawnSync('git', ['show', `HEAD:${file}`], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout : null;
}

/**
 * Only new format problems stop a commit: a file that was already unformatted at HEAD
 * passes, so a one-line fix never forces a reformat of the whole file. A new file, or
 * one that was clean at HEAD, must stay clean.
 */
async function unformattedFiles(files) {
  const prettier = await import('prettier');
  const unformatted = [];
  for (const file of files) {
    const info = await prettier.getFileInfo(file, { ignorePath: '.prettierignore' });
    if (info.ignored || info.inferredParser === null) {
      continue;
    }
    const options = { ...(await prettier.resolveConfig(file)), filepath: file };
    if (await prettier.check(readFileSync(file, 'utf8'), options)) {
      continue;
    }
    const headCopy = headCopyOf(file);
    const wasClean = headCopy === null || (await prettier.check(headCopy, options));
    if (wasClean) {
      unformatted.push(file);
    }
  }
  return unformatted;
}

async function main() {
  const files = stagedFiles();
  const toLint = files.filter((file) => LINTED.test(file));
  const eslintPassed = toLint.length === 0 || lintPassed(toLint);
  const unformatted = await unformattedFiles(files.filter((file) => FORMATTED.test(file)));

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
