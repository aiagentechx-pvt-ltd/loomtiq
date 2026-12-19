/**
 * The pre-commit check: ESLint and Prettier on the staged files only, so a lint
 * or format mistake is caught before the commit instead of in CI.
 * It reads the working-tree copy of each staged file.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const LINTED = /\.(ts|tsx|js|jsx|mjs|cjs)$/;
// Markdown is left out: CI has no Prettier step and several docs are not Prettier-clean yet.
const FORMATTED = /\.(ts|tsx|js|jsx|mjs|cjs|json|css|yml|yaml)$/;
// Keeps each command line well under the Windows limit of 32,767 characters.
const FILES_PER_RUN = 50;
// The shared readability baseline (R01), the same file the Nx lint target passes.
const SUPPRESSIONS_FILE = 'eslint-suppressions.json';

const require = createRequire(import.meta.url);

function stagedFiles() {
  const result = spawnSync('git', ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'], {
    encoding: 'utf8',
  });
  if (result.status !== 0) {
    throw new Error(`git diff --cached failed: ${result.stderr}`);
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

/** A package's own bin file, found through its package.json (its exports hide the bin path). */
function binOf(packageName) {
  const manifestPath = require.resolve(`${packageName}/package.json`);
  const { bin } = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const binFile = typeof bin === 'string' ? bin : bin[packageName];
  return join(dirname(manifestPath), binFile);
}

/** Runs a package's own bin with this node, so no shell or .cmd shim is involved. */
function runTool(binPath, args, files) {
  let passed = true;
  for (const chunk of inChunks(files)) {
    const result = spawnSync(process.execPath, [binPath, ...args, ...chunk], { stdio: 'inherit' });
    if (result.status !== 0) {
      passed = false;
    }
  }
  return passed;
}

/** ESLint stops when a named suppressions file is missing, so the flag is passed only when it exists. */
function eslintArgs() {
  const args = ['--no-warn-ignored'];
  if (existsSync(SUPPRESSIONS_FILE)) {
    args.push(`--suppressions-location=${SUPPRESSIONS_FILE}`);
  }
  return args;
}

function main() {
  const files = stagedFiles();
  const toLint = files.filter((file) => LINTED.test(file));
  const toFormat = files.filter((file) => FORMATTED.test(file));

  const eslintPassed = toLint.length === 0 || runTool(binOf('eslint'), eslintArgs(), toLint);
  const prettierPassed =
    toFormat.length === 0 || runTool(binOf('prettier'), ['--check', '--log-level=warn'], toFormat);

  if (eslintPassed && prettierPassed) {
    return 0;
  }
  console.error('\npre-commit: the staged files above need fixing before this commit.');
  if (!eslintPassed) {
    console.error('  ESLint:   pnpm exec eslint --fix <file>   (then fix what remains by hand)');
  }
  if (!prettierPassed) {
    console.error('  Prettier: pnpm exec prettier --write <file>');
  }
  console.error('Then stage the fixes and commit again. CI runs the same checks either way.');
  return 1;
}

process.exitCode = main();
