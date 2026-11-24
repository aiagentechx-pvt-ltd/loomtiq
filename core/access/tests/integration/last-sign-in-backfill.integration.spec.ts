import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { migrate, uuidv7 } from '@loomtiq/db';
import {
  applyAsAccessOwner,
  createMigratorRole,
  dropMigratorRole,
  dropScratchDatabase,
  plantSignedInUsers,
  readLastSignIns,
  recreateScratchDatabase,
  scratchDatabaseUrl,
  tableIsForced,
} from './scratch-database.sql-escape';

const MIGRATIONS = resolve(__dirname, '../../infra/migrations');
const TAG = '0005_access_from_employee';

function statementsOf(file: string): string[] {
  return readFileSync(file, 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

describe('migration 0005 backfills the last sign-in under forced row-level security', () => {
  const maintenanceUrl =
    process.env.MIGRATION_DATABASE_URL ?? 'postgresql://loomtiq:loomtiq@127.0.0.1:5432/loomtiq';
  const appCredentials = new URL(
    process.env.DATABASE_URL ?? 'postgresql://loomtiq_app:loomtiq_app@127.0.0.1:5432/loomtiq',
  );
  const scratch = 'loomtiq_access_last_sign_in_scratch';
  const role = 'loomtiq_access_last_sign_in_migrator';
  const scratchUrl = scratchDatabaseUrl(maintenanceUrl, scratch);
  const workDirs: string[] = [];

  afterAll(async () => {
    for (const dir of workDirs) {
      rmSync(dir, { recursive: true, force: true });
    }
    await dropScratchDatabase(maintenanceUrl, scratch);
    await dropMigratorRole(maintenanceUrl, role).catch(() => undefined);
  });

  it('gives each signed-in user their own latest session, as a migrator that is not a superuser', async () => {
    await recreateScratchDatabase(maintenanceUrl, scratch);
    const upTo0004 = mkdtempSync(join(tmpdir(), 'loomtiq-access-0004-'));
    workDirs.push(upTo0004);
    cpSync(MIGRATIONS, upTo0004, { recursive: true });
    const journalPath = join(upTo0004, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as { entries: { idx: number }[] };
    journal.entries = journal.entries.filter((entry) => entry.idx <= 4);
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
          migrationsFolder: upTo0004,
          appendOnlyTables: [],
        },
      ],
      check: false,
    });

    const [signedIn, never, other] = [uuidv7(), uuidv7(), uuidv7()];
    const tenants = [uuidv7(), uuidv7()];
    await plantSignedInUsers(scratchUrl, [
      {
        id: signedIn,
        tenantId: tenants[0] ?? '',
        sessions: ['2026-10-01T08:00:00Z', '2026-11-01T09:30:00Z'],
      },
      { id: never, tenantId: tenants[0] ?? '', sessions: [] },
      { id: other, tenantId: tenants[1] ?? '', sessions: ['2026-09-15T10:00:00Z'] },
    ]);

    await createMigratorRole(maintenanceUrl, role, 'migrator-pass');
    const asRole = new URL(scratchUrl);
    asRole.username = role;
    asRole.password = 'migrator-pass';
    await applyAsAccessOwner(asRole.toString(), statementsOf(join(MIGRATIONS, `${TAG}.sql`)));

    const seen = await readLastSignIns(scratchUrl);
    expect(seen.get(signedIn)).toBe('2026-11-01T09:30:00.000Z');
    expect(seen.get(other)).toBe('2026-09-15T10:00:00.000Z');
    expect(seen.get(never)).toBeNull();
    expect(await tableIsForced(scratchUrl, 'app_user')).toBe(true);
    expect(await tableIsForced(scratchUrl, 'browser_session')).toBe(true);
  });
});
