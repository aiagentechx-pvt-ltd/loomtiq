import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { MigrationError } from './errors';
import { assertPostgresIdentifier } from './identifiers';

const SKIP_DIRECTORIES = new Set(['node_modules', 'dist', 'coverage', 'tmp', '.git', '.nx']);
const MODULE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export interface ModuleRegistration {
  moduleName: string;
  schema: string;
  migrationsFolder: string;
  /**
   * Tables the app role may only insert into and select.
   * Omitted on hand-built fixtures; `discoverModules` always sets it.
   */
  appendOnlyTables?: readonly string[];
  /**
   * Tables the app role may select, insert into, and delete from, never update.
   * Omitted on hand-built fixtures; `discoverModules` always sets it.
   */
  prunableTables?: readonly string[];
}

interface RegistrationFile {
  module?: unknown;
  schema?: unknown;
  appendOnlyTables?: unknown;
  prunableTables?: unknown;
}

/** Find `infra/migration.json` files. Platform does not import product code. */
export function discoverModules(root: string): ModuleRegistration[] {
  const found: ModuleRegistration[] = [];
  walk(root, found);
  found.sort((left, right) => left.schema.localeCompare(right.schema));
  const schemas = new Set<string>();
  for (const registration of found) {
    if (schemas.has(registration.schema)) {
      throw new MigrationError(
        `More than one module registers Postgres schema ${registration.schema}.`,
      );
    }
    schemas.add(registration.schema);
  }
  return found;
}

function walk(directory: string, found: ModuleRegistration[]): void {
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory() || SKIP_DIRECTORIES.has(entry.name)) {
      continue;
    }
    const full = join(directory, entry.name);
    if (entry.name === 'infra' && existsSync(join(full, 'migration.json'))) {
      found.push(readRegistration(full));
      continue;
    }
    walk(full, found);
  }
}

function readRegistration(infraDirectory: string): ModuleRegistration {
  const path = join(infraDirectory, 'migration.json');
  let parsed: RegistrationFile;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8')) as RegistrationFile;
  } catch (error) {
    throw new MigrationError(`Cannot read ${path}.`, { cause: error });
  }
  if (typeof parsed.module !== 'string' || !MODULE_NAME.test(parsed.module)) {
    throw new MigrationError(`${path} module must be a kebab-case name.`);
  }
  if (typeof parsed.schema !== 'string') {
    throw new MigrationError(`${path} schema must be a string.`);
  }
  assertPostgresIdentifier(parsed.schema, 'schema');
  const folderName = basename(dirname(infraDirectory));
  if (parsed.module !== folderName) {
    throw new MigrationError(
      `${path} module "${parsed.module}" does not match the directory "${folderName}".`,
    );
  }
  const migrationsFolder = join(infraDirectory, 'migrations');
  if (!existsSync(join(migrationsFolder, 'meta', '_journal.json'))) {
    throw new MigrationError(`${parsed.module} is missing infra/migrations/meta/_journal.json.`);
  }
  const appendOnlyTables = readTableNames(path, 'appendOnlyTables', parsed.appendOnlyTables);
  const prunableTables = readTableNames(path, 'prunableTables', parsed.prunableTables);
  const both = appendOnlyTables.find((table) => prunableTables.includes(table));
  if (both !== undefined) {
    throw new MigrationError(
      `${path} lists table ${both} in both appendOnlyTables and prunableTables.`,
    );
  }
  return {
    moduleName: parsed.module,
    schema: parsed.schema,
    migrationsFolder,
    appendOnlyTables,
    prunableTables,
  };
}

function readTableNames(path: string, key: string, value: unknown): string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new MigrationError(`${path} ${key} must be an array of table names.`);
  }
  const names: string[] = [];
  for (const table of value) {
    if (typeof table !== 'string') {
      throw new MigrationError(`${path} ${key} must be an array of table names.`);
    }
    try {
      assertPostgresIdentifier(table, 'table');
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      throw new MigrationError(`${path} ${key}: ${detail}`);
    }
    if (names.includes(table)) {
      throw new MigrationError(`${path} lists table ${table} more than once.`);
    }
    names.push(table);
  }
  return names;
}
