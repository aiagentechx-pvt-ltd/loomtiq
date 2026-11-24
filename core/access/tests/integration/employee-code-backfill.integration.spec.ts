import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { migrate, uuidv7 } from '@loomtiq/db';
import {
  applyAsAccessOwner,
  createMigratorRole,
  dropMigratorRole,
  dropScratchDatabase,
  plantUsers,
  readUsers,
  recreateScratchDatabase,
  scratchDatabaseUrl,
  userTableIsForced,
} from './scratch-database.sql-escape';

const MIGRATIONS = resolve(__dirname, '../../infra/migrations');
const TAG = '0003_employee_code_login';

/** Migration 0003 as the runner splits it: one statement per breakpoint marker. */
function statementsOf(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

describe('migration 0003 backfills employee codes under forced row-level security', () => {
  const maintenanceUrl =
    process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
  const appCredentials = new URL(
    process.env.DATABASE_URL ?? 'postgresql://loomtiq_app:loomtiq_app@127.0.0.1:5432/loomtiq',
  );
  const scratch = 'loomtiq_access_employee_code_scratch';
  const role = 'loomtiq_access_employee_code_migrator';
  const scratchUrl = scratchDatabaseUrl(maintenanceUrl, scratch);
  const workDirs: string[] = [];

  afterAll(async () => {
    for (const dir of workDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    await dropScratchDatabase(maintenanceUrl, scratch);
    await dropMigratorRole(maintenanceUrl, role).catch(() => undefined);
  });

  async function migrateThrough0002AndPlantUsers(): Promise<string[]> {
    await recreateScratchDatabase(maintenanceUrl, scratch);
    const upTo0002 = mkdtempSync(join(tmpdir(), 'loomtiq-access-0002-'));
    workDirs.push(upTo0002);
    cpSync(resolve(__dirname, '../../infra/migrations'), upTo0002, { recursive: true });
    const journalPath = join(upTo0002, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number }[] };
    journal.entries = journal.entries.filter((entry) => entry.idx <= 2);
    writeFileSync(journalPath, JSON.stringify(journal));

    const appHost = new URL(scratchUrl);
    appHost.username = appCredentials.username;
    appHost.password = appCredentials.password;
    await migrate({
      migrationUrl: scratchUrl,
      appUrl: appHost.toString(),
      modules: [
        {
          moduleName: 'access',
          schema: 'access',
          migrationsFolder: upTo0002,
          appendOnlyTables: [],
        },
      ],
      check: false,
    });

    // Two tenants, so a policy that hid one tenant's rows would show as an unfilled row.
    const ids = [uuidv7(), uuidv7(), uuidv7()];
    const tenants = [uuidv7(), uuidv7()];
    await plantUsers(scratchUrl, [
      { id: ids[0] ?? '', tenantId: tenants[0] ?? '', email: 'a@one.example' },
      { id: ids[1] ?? '', tenantId: tenants[0] ?? '', email: 'b@one.example' },
      { id: ids[2] ?? '', tenantId: tenants[1] ?? '', email: 'c@two.example' },
    ]);
    return ids;
  }

  it('fills every user in both tenants as a migrator that is not a superuser', async () => {
    const ids = await migrateThrough0002AndPlantUsers();
    await createMigratorRole(maintenanceUrl, role, 'migrator-pass');
    const asRole = new URL(scratchUrl);
    asRole.username = role;
    asRole.password = 'migrator-pass';

    await applyAsAccessOwner(asRole.toString(), statementsOf(join(MIGRATIONS, `${TAG}.sql`)));

    const users = await readUsers(scratchUrl);
    expect(users.map((user) => user.id).sort()).toEqual([...ids].sort());
    expect(new Set(users.map((user) => user.tenantId)).size).toBe(2);
    for (const user of users) {
      expect(user.employeeCode).toBe(user.id);
      expect(user.employeeCodeKey).toBe(user.id.toLowerCase());
    }
    expect(await userTableIsForced(scratchUrl)).toBe(true);
  });
});
