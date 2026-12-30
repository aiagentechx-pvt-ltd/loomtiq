import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');
const migrationSql = readdirSync(folder)
  .filter((name) => name.endsWith('.sql'))
  .map((name) => readFileSync(join(folder, name), 'utf8'))
  .join('\n');

describe('quality row level security', () => {
  it.each(['inspection_request', 'disposition'])(
    'QA-T02 TC7 embeds the branch policy for %s',
    (table) => {
      expect(migrationSql).toContain(
        rowLevelSecuritySql({ schema: 'quality', table, ownership: 'branch' }),
      );
    },
  );

  it('QUA-U2 TC8 embeds the branch policy for inspection_request_stock_key', () => {
    expect(migrationSql).toContain(
      rowLevelSecuritySql({
        schema: 'quality',
        table: 'inspection_request_stock_key',
        ownership: 'branch',
      }),
    );
  });

  it.each([
    'inspection',
    'inspection_unit',
    'characteristic_result',
    'defect_record',
    'result_void',
  ])('#945 TC1 embeds the branch policy for %s', (table) => {
    expect(migrationSql).toContain(
      rowLevelSecuritySql({ schema: 'quality', table, ownership: 'branch' }),
    );
  });

  it.each(['unit_result', 'lot_result', 'result_measure', 'disposition_line'])(
    '#948 TC1 embeds the branch policy for %s',
    (table) => {
      expect(migrationSql).toContain(
        rowLevelSecuritySql({ schema: 'quality', table, ownership: 'branch' }),
      );
    },
  );

  it('#2047 TC1 embeds the branch policy for inspection_sample_unit', () => {
    expect(migrationSql).toContain(
      rowLevelSecuritySql({
        schema: 'quality',
        table: 'inspection_sample_unit',
        ownership: 'branch',
      }),
    );
  });

  it('QUA-RCV1 TC7 embeds the branch policy for receipt_result', () => {
    expect(migrationSql).toContain(
      rowLevelSecuritySql({ schema: 'quality', table: 'receipt_result', ownership: 'branch' }),
    );
  });

  it('#1794 TC1 embeds the branch policy for outbox_event', () => {
    expect(migrationSql).toContain(
      rowLevelSecuritySql({ schema: 'quality', table: 'outbox_event', ownership: 'branch' }),
    );
  });

  it.each(['supplier_period_stat', 'supplier_period_event'])(
    '#1797 TC4 embeds the branch policy for %s',
    (table) => {
      expect(migrationSql).toContain(
        rowLevelSecuritySql({ schema: 'quality', table, ownership: 'branch' }),
      );
    },
  );
});
