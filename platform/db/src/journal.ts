import { readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { MigrationError } from './errors';
import { migrationOwnerRole } from './identifiers';
import { assertTransactionalSql, hashSql, splitSqlStatements } from './sql-text';

const TAG = /^[A-Za-z0-9_-]+$/;

export interface LoadedMigration {
  moduleName: string;
  schema: string;
  ownerRole: string;
  tag: string;
  when: number;
  idx: number;
  sql: string;
  hash: string;
  statements: string[];
}

export interface AppliedMigrationRow {
  tag: string;
  hash: string;
}

interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface JournalFile {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

export function loadModuleMigrations(
  moduleName: string,
  schema: string,
  migrationsFolder: string,
): LoadedMigration[] {
  const journalPath = resolve(migrationsFolder, 'meta', '_journal.json');
  let journal: JournalFile;
  try {
    journal = JSON.parse(readFileSync(journalPath, 'utf8')) as JournalFile;
  } catch (error) {
    throw new MigrationError(`Cannot read the migration journal for ${schema} at ${journalPath}.`, {
      cause: error,
    });
  }
  if (
    journal.version !== '7' ||
    journal.dialect !== 'postgresql' ||
    !Array.isArray(journal.entries)
  ) {
    throw new MigrationError(
      `Migration journal for ${schema} must be drizzle-kit version 7 for postgresql.`,
    );
  }

  const ownerRole = migrationOwnerRole(schema);
  return journal.entries.map((entry, index) => {
    if (entry.idx !== index || typeof entry.when !== 'number' || !TAG.test(entry.tag)) {
      throw new MigrationError(
        `Migration journal for ${schema} has an invalid entry at index ${index}.`,
      );
    }
    const sqlPath = resolve(migrationsFolder, `${entry.tag}.sql`);
    if (!sqlPath.startsWith(resolve(migrationsFolder) + sep)) {
      throw new MigrationError(`Migration tag ${entry.tag} escapes ${migrationsFolder}.`);
    }
    let sql: string;
    try {
      sql = readFileSync(sqlPath, 'utf8');
    } catch (error) {
      throw new MigrationError(`Missing migration file ${sqlPath}.`, { cause: error });
    }
    const label = `${schema}/${entry.tag}`;
    assertTransactionalSql(sql, label);
    return {
      moduleName,
      schema,
      ownerRole,
      tag: entry.tag,
      when: entry.when,
      idx: entry.idx,
      sql,
      hash: hashSql(sql),
      statements: splitSqlStatements(sql),
    };
  });
}

export function orderMigrations(migrations: readonly LoadedMigration[]): LoadedMigration[] {
  return [...migrations].sort((left, right) => {
    if (left.when !== right.when) {
      return left.when - right.when;
    }
    const schemaOrder = left.schema.localeCompare(right.schema);
    if (schemaOrder !== 0) {
      return schemaOrder;
    }
    return left.idx - right.idx;
  });
}

function migrationKey(migration: LoadedMigration): string {
  return `${migration.schema}:${migration.tag}`;
}

export function pendingMigrations(
  ordered: readonly LoadedMigration[],
  appliedBySchema: ReadonlyMap<string, readonly AppliedMigrationRow[]>,
): LoadedMigration[] {
  const bySchema = new Map<string, LoadedMigration[]>();
  for (const migration of ordered) {
    const list = bySchema.get(migration.schema) ?? [];
    list.push(migration);
    bySchema.set(migration.schema, list);
  }

  for (const [schema, applied] of appliedBySchema) {
    if (applied.length > 0 && !bySchema.has(schema)) {
      throw new MigrationError(
        `Schema ${schema} has applied migrations that are not in the journal.`,
      );
    }
  }

  const pendingKeys = new Set<string>();
  for (const [schema, migrations] of bySchema) {
    const journal = [...migrations].sort((left, right) => left.idx - right.idx);
    const applied = appliedBySchema.get(schema) ?? [];
    if (applied.length > journal.length) {
      throw new MigrationError(
        `Schema ${schema} has applied migrations that are not in the journal.`,
      );
    }
    for (let index = 0; index < applied.length; index += 1) {
      const file = journal[index];
      const row = applied[index];
      if (!file || !row || file.tag !== row.tag) {
        throw new MigrationError(
          `Schema ${schema} journal does not match the applied migration order at position ${index}. Migrations are forward-only.`,
        );
      }
      if (file.hash !== row.hash) {
        throw new MigrationError(
          `Schema ${schema} migration ${file.tag} changed after it was applied. Add a new migration instead of editing it.`,
        );
      }
    }
    for (const migration of journal.slice(applied.length)) {
      pendingKeys.add(migrationKey(migration));
    }
  }

  return ordered.filter((migration) => pendingKeys.has(migrationKey(migration)));
}
