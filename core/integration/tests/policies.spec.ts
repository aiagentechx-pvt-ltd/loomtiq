import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');
const migrationSchema = z.object({ appendOnlyTables: z.array(z.string()) });
const schemaFiles = ['schema.ts', 'delivery-schema.ts', 'reconciliation-schema.ts'];
const reconciliationTables = [
  'stock_snapshot',
  'stock_snapshot_line',
  'stock_check',
  'stock_check_line',
];
const branchTables = [
  'connection',
  'flow',
  'unit_mapping',
  'intake_cursor',
  'run',
  'delivery',
  'delivery_attempt',
  ...reconciliationTables,
];

describe('integration row level security', () => {
  it('#491 TC4 embeds the branch policy from platform/tenancy for every table', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of branchTables) {
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'integration', table, ownership: 'branch' }),
      );
    }
  });

  it('#491 TC4 lists every table the schema declares', () => {
    const source = schemaFiles
      .map((file) => readFileSync(join(process.cwd(), 'infra', file), 'utf8'))
      .join('\n');
    const declared = [...source.matchAll(/integration\s*\.table\(\s*'([a-z_0-9]+)'/g)]
      .map((match) => match[1])
      .sort();
    expect(declared).toEqual([...branchTables].sort());
  });

  it('#491 TC4 #493 TC3 lists the unit mappings, the attempts and the reconciliation tables as append-only', () => {
    const migration = migrationSchema.parse(
      JSON.parse(readFileSync(join(process.cwd(), 'infra/migration.json'), 'utf8')),
    );
    expect(migration.appendOnlyTables).toEqual([
      'unit_mapping',
      'delivery_attempt',
      ...reconciliationTables,
    ]);
  });
});
