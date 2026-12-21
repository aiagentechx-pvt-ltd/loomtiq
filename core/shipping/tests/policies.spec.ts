import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');
const migrationSchema = z.object({ appendOnlyTables: z.array(z.string()) });
const branchTables = ['dispatch', 'dispatch_line'];

describe('shipping row level security', () => {
  it('FGD-T05 TC5 embeds the branch policy from platform/tenancy for every table', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of branchTables) {
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'shipping', table, ownership: 'branch' }),
      );
    }
  });

  it('FGD-T05 TC5 lists every table the schema declares', () => {
    const declared = [
      ...readFileSync(join(process.cwd(), 'infra/schema.ts'), 'utf8').matchAll(
        /shipping\s*\.table\(\s*'([a-z_0-9]+)'/g,
      ),
    ]
      .map((match) => match[1])
      .sort();
    expect(declared).toEqual([...branchTables].sort());
  });

  it('FGD-T05 TC5 lists only the line table as append-only', () => {
    const migration = migrationSchema.parse(
      JSON.parse(readFileSync(join(process.cwd(), 'infra/migration.json'), 'utf8')),
    );
    expect(migration.appendOnlyTables).toEqual(['dispatch_line']);
  });
});
