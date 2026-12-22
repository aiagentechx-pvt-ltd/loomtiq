import type { PoolClient } from 'pg';
import { assertAppendOnlyTablesExist } from '../src/append-only.sql-escape';

function clientWith(existing: ReadonlySet<string>): PoolClient {
  return {
    query: async (_sql: string, params?: unknown[]) => ({
      rows: [{ exists: existing.has(String(params?.[1])) }],
    }),
  } as unknown as PoolClient;
}

describe('assertAppendOnlyTablesExist', () => {
  const migrationJson = '/tmp/mig-log/infra/migration.json';

  it('names the missing schema.table and the migration.json', async () => {
    await expect(
      assertAppendOnlyTablesExist(
        clientWith(new Set(['event'])),
        'mig_log',
        ['event', 'evnet'],
        migrationJson,
      ),
    ).rejects.toThrow(`Append-only table mig_log.evnet listed in ${migrationJson} does not exist.`);
  });

  it('names every missing table', async () => {
    await expect(
      assertAppendOnlyTablesExist(
        clientWith(new Set()),
        'mig_log',
        ['evnet', 'note'],
        migrationJson,
      ),
    ).rejects.toThrow(
      `Append-only tables mig_log.evnet, mig_log.note listed in ${migrationJson} do not exist.`,
    );
  });

  it('resolves when every listed table exists', async () => {
    await expect(
      assertAppendOnlyTablesExist(
        clientWith(new Set(['event'])),
        'mig_log',
        ['event'],
        migrationJson,
      ),
    ).resolves.toBeUndefined();
  });

  it('WRT-R01 TC5 names prunableTables when a listed table is missing', async () => {
    await expect(
      assertAppendOnlyTablesExist(
        clientWith(new Set()),
        'mig_log',
        ['evnet'],
        migrationJson,
        'prunableTables',
      ),
    ).rejects.toThrow(
      `Prunable table mig_log.evnet listed in ${migrationJson} under prunableTables does not exist.`,
    );
  });
});
