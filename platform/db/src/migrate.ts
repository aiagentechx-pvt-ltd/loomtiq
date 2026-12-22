import { dirname, join } from 'node:path';
import { Pool, type PoolClient } from 'pg';
import { ignoreAdminShutdown } from './client';
import type { ModuleRegistration } from './discover';
import { parseDatabaseUrl } from './env';
import { MigrationError } from './errors';
import { loadModuleMigrations, orderMigrations, pendingMigrations } from './journal';
import { APP_ROLE } from './roles';
import {
  assertAppendOnlyTablesExist,
  revokeAppendOnlyPrivileges,
  revokeUpdatePrivileges,
} from './append-only.sql-escape';
import {
  applyMigration,
  ensureAppRole,
  ensureMigrationTable,
  ensureModuleOwnership,
  grantAppDml,
  lockMigrations,
  readAppliedMigrations,
  revokePublicCreate,
  unlockMigrations,
  withRoleSetupLock,
} from './roles.sql-escape';

export interface MigrateOptions {
  migrationUrl: string;
  appUrl: string;
  modules: readonly ModuleRegistration[];
  /** When true, fail if any migration is pending and do not apply SQL. */
  check: boolean;
}

export interface AppliedMigration {
  moduleName: string;
  schema: string;
  tag: string;
}

export interface MigrateResult {
  applied: AppliedMigration[];
}

export async function migrate(options: MigrateOptions): Promise<MigrateResult> {
  const app = parseDatabaseUrl(options.appUrl, 'DATABASE_URL');
  if (app.username !== APP_ROLE) {
    throw new MigrationError(
      `DATABASE_URL must connect as ${APP_ROLE}. Migrations use MIGRATION_DATABASE_URL.`,
    );
  }
  parseDatabaseUrl(options.migrationUrl, 'MIGRATION_DATABASE_URL');

  const pool = ignoreAdminShutdown(new Pool({ connectionString: options.migrationUrl, max: 1 }));
  const client = await pool.connect();
  let locked = false;
  try {
    await lockMigrations(client);
    locked = true;
    // Role rows are cluster-wide. The per-database migration lock does not
    // cover a migrator connected to another database.
    await withRoleSetupLock(options.migrationUrl, async () => {
      await ensureAppRole(client, app.password);
      await revokePublicCreate(client);
      for (const registration of options.modules) {
        await ensureModuleOwnership(client, registration.schema);
      }
    });
    for (const registration of options.modules) {
      await ensureMigrationTable(client, registration.schema);
      await grantAppDml(client, registration.schema);
      // Inside lockMigrations, immediately after the grant, so a second migrator
      // cannot put UPDATE back between the two statements.
      await revokeListedPrivileges(client, registration);
    }

    const loaded = options.modules.flatMap((registration) =>
      loadModuleMigrations(
        registration.moduleName,
        registration.schema,
        registration.migrationsFolder,
      ),
    );
    const ordered = orderMigrations(loaded);
    const appliedBySchema = new Map<string, Array<{ tag: string; hash: string }>>();
    for (const registration of options.modules) {
      appliedBySchema.set(
        registration.schema,
        await readAppliedMigrations(client, registration.schema),
      );
    }
    const pending = pendingMigrations(ordered, appliedBySchema);
    for (const registration of options.modules) {
      const stillPending = pending.some((migration) => migration.schema === registration.schema);
      if (!stillPending) {
        await requireAppendOnlyTables(client, registration);
      }
    }
    if (options.check) {
      if (pending.length > 0) {
        const lines = pending.map((migration) => `- ${migration.schema} ${migration.tag}`);
        throw new MigrationError(`Pending migrations:\n${lines.join('\n')}`);
      }
      return { applied: [] };
    }

    const lastPendingTag = new Map<string, string>();
    for (const migration of pending) {
      lastPendingTag.set(migration.schema, migration.tag);
    }

    const applied: AppliedMigration[] = [];
    for (const migration of pending) {
      try {
        await applyMigration(client, migration);
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        throw new MigrationError(
          `Migration ${migration.schema}/${migration.tag} rolled back: ${detail}`,
          { cause: error },
        );
      }
      await grantAppDml(client, migration.schema);
      const registration = options.modules.find((item) => item.schema === migration.schema);
      if (registration) {
        // Same lock as the grant above. Role setup's advisory lock has already
        // been released; this database's migration lock is still held.
        await revokeListedPrivileges(client, registration);
        if (lastPendingTag.get(migration.schema) === migration.tag) {
          await requireAppendOnlyTables(client, registration);
        }
      }
      applied.push({
        moduleName: migration.moduleName,
        schema: migration.schema,
        tag: migration.tag,
      });
    }
    return { applied };
  } finally {
    if (locked) {
      try {
        await unlockMigrations(client);
      } catch {
        // Disconnecting releases the session advisory lock.
      }
    }
    client.release();
    await pool.end();
  }
}

function migrationJsonPath(registration: ModuleRegistration): string {
  return join(dirname(registration.migrationsFolder), 'migration.json');
}

async function revokeListedPrivileges(
  client: PoolClient,
  registration: ModuleRegistration,
): Promise<void> {
  await revokeAppendOnlyPrivileges(
    client,
    registration.schema,
    registration.appendOnlyTables ?? [],
  );
  await revokeUpdatePrivileges(client, registration.schema, registration.prunableTables ?? []);
}

async function requireAppendOnlyTables(
  client: PoolClient,
  registration: ModuleRegistration,
): Promise<void> {
  await assertAppendOnlyTablesExist(
    client,
    registration.schema,
    registration.appendOnlyTables ?? [],
    migrationJsonPath(registration),
  );
  await assertAppendOnlyTablesExist(
    client,
    registration.schema,
    registration.prunableTables ?? [],
    migrationJsonPath(registration),
    'prunableTables',
  );
}
