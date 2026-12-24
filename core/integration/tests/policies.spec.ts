import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');
const migrationSchema = z.object({ appendOnlyTables: z.array(z.string()) });
const branchTables = ['connection', 'flow', 'unit_mapping', 'intake_cursor'];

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
    const declared = [
      ...readFileSync(join(process.cwd(), 'infra/schema.ts'), 'utf8').matchAll(
        /integration\s*\.table\(\s*'([a-z_0-9]+)'/g,
      ),
    ]
      .map((match) => match[1])
      .sort();
    expect(declared).toEqual([...branchTables].sort());
  });

  it('#491 TC4 lists only the unit mappings as append-only', () => {
    const migration = migrationSchema.parse(
      JSON.parse(readFileSync(join(process.cwd(), 'infra/migration.json'), 'utf8')),
    );
    expect(migration.appendOnlyTables).toEqual(['unit_mapping']);
  });
});
