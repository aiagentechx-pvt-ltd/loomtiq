import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { MigrationError } from './errors';

const ENV_LINE = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

/** Load the nearest `.env` without overriding variables already set. */
export function loadDotEnv(start: string = process.cwd()): void {
  let dir = start;
  for (let depth = 0; depth < 8; depth += 1) {
    const candidate = resolve(dir, '.env');
    if (existsSync(candidate)) {
      applyEnvFile(readFileSync(candidate, 'utf8'));
      return;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) {
      return;
    }
    dir = parent;
  }
}

function applyEnvFile(contents: string): void {
  for (const line of contents.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const match = ENV_LINE.exec(line);
    if (!match) {
      continue;
    }
    const key = match[1];
    if (!key || process.env[key] !== undefined) {
      continue;
    }
    let value = match[2] ?? '';
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    process.env[key] = value;
  }
}

export function findWorkspaceRoot(start: string = process.cwd()): string {
  let dir = start;
  for (let depth = 0; depth < 8; depth += 1) {
    if (existsSync(resolve(dir, 'nx.json'))) {
      return dir;
    }
    const parent = resolve(dir, '..');
    if (parent === dir) {
      break;
    }
    dir = parent;
  }
  throw new MigrationError(`nx.json was not found from ${start}.`);
}

export interface DatabaseTarget {
  username: string;
  password: string;
  href: string;
}

export function parseDatabaseUrl(value: string, label: string): DatabaseTarget {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new MigrationError(`${label} must be a postgres connection string.`);
  }
  if (url.protocol !== 'postgres:' && url.protocol !== 'postgresql:') {
    throw new MigrationError(`${label} must use the postgres protocol.`);
  }
  const username = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  if (!username || !password) {
    throw new MigrationError(`${label} must include a username and password.`);
  }
  return { username, password, href: url.toString() };
}
