// Fails when a production dependency carries a licence outside tools/licenses/policy.json.
// Run with `pnpm licenses:check`. Copyleft licences that would reach our code (GPL, AGPL,
// SSPL) and packages with no licence are not on the allowed list, so they fail unless a
// named exception covers that exact package version.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Split an SPDX expression into identifiers, parentheses, and the operators OR and AND. */
function tokenize(expression) {
  return expression.replace(/\(/g, ' ( ').replace(/\)/g, ' ) ').trim().split(/\s+/).filter(Boolean);
}

/**
 * Whether an SPDX licence expression is acceptable: an identifier must be on the allowed list,
 * `A OR B` needs either side, `A AND B` needs both. AND binds tighter than OR. `X WITH Y` is
 * one identifier and must be listed as written. Anything that does not parse is not acceptable.
 */
export function isAllowed(expression, allowed) {
  if (typeof expression !== 'string' || expression.trim() === '') return false;
  const allowedSet = new Set(allowed);
  const tokens = tokenize(expression);
  let position = 0;

  function parseOr() {
    let result = parseAnd();
    while (tokens[position] === 'OR') {
      position += 1;
      const right = parseAnd();
      result = result || right;
    }
    return result;
  }

  function parseAnd() {
    let result = parseTerm();
    while (tokens[position] === 'AND') {
      position += 1;
      const right = parseTerm();
      result = result && right;
    }
    return result;
  }

  function parseTerm() {
    const token = tokens[position];
    if (token === '(') {
      position += 1;
      const inner = parseOr();
      if (tokens[position] !== ')')
        throw new SyntaxError(`Unclosed parenthesis in "${expression}"`);
      position += 1;
      return inner;
    }
    if (
      token === undefined ||
      token === ')' ||
      token === 'OR' ||
      token === 'AND' ||
      token === 'WITH'
    ) {
      throw new SyntaxError(`Unexpected "${token ?? 'end'}" in "${expression}"`);
    }
    position += 1;
    let identifier = token;
    if (tokens[position] === 'WITH') {
      identifier = `${token} WITH ${tokens[position + 1] ?? ''}`;
      position += 2;
    }
    return allowedSet.has(identifier);
  }

  try {
    const result = parseOr();
    return position === tokens.length && result;
  } catch {
    return false;
  }
}

/**
 * Check the output of `pnpm licenses list --json` against a policy. Returns the violations
 * and the exceptions that no longer match a package that needs them.
 */
export function checkLicenses(listing, policy) {
  const violations = [];
  const usedExceptions = new Set();
  for (const [licence, packages] of Object.entries(listing)) {
    for (const pkg of packages) {
      for (const version of pkg.versions ?? [pkg.version]) {
        const id = `${pkg.name}@${version}`;
        if (isAllowed(licence, policy.allowed)) continue;
        if (Object.hasOwn(policy.exceptions ?? {}, id)) {
          usedExceptions.add(id);
          continue;
        }
        violations.push({ id, licence });
      }
    }
  }
  const staleExceptions = Object.keys(policy.exceptions ?? {}).filter(
    (id) => !usedExceptions.has(id),
  );
  return { violations, staleExceptions };
}

function readListing() {
  const args = ['licenses', 'list', '--json', '--prod'];
  const execPath = process.env.npm_execpath;
  const result = execPath
    ? spawnSync(process.execPath, [execPath, ...args], {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
      })
    : spawnSync('pnpm', args, {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        shell: process.platform === 'win32',
      });
  if (result.status !== 0) {
    throw new Error(`pnpm licenses list failed (exit ${result.status}): ${result.stderr}`);
  }
  return JSON.parse(result.stdout);
}

function main() {
  const here = dirname(fileURLToPath(import.meta.url));
  const policy = JSON.parse(readFileSync(join(here, 'policy.json'), 'utf8'));
  const listing = readListing();
  const { violations, staleExceptions } = checkLicenses(listing, policy);
  const total = Object.values(listing).reduce((sum, packages) => sum + packages.length, 0);

  for (const { id, licence } of violations) {
    console.error(`Not allowed: ${id} is licensed "${licence}".`);
  }
  for (const id of staleExceptions) {
    console.error(
      `Stale exception: ${id} is no longer a production dependency needing one. Remove it from policy.json.`,
    );
  }
  if (violations.length > 0 || staleExceptions.length > 0) {
    console.error(
      'See tools/licenses/policy.json. An exception needs a reason and an issue, and review by the Office of the CTO.',
    );
    process.exit(1);
  }
  console.log(`Licences OK: ${total} production packages checked.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
