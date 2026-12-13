import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');
const branchTables = [
  'purchase_order',
  'purchase_order_line',
  'expected_receipt',
  'expected_receipt_line',
  'goods_receipt',
  'goods_receipt_line',
  'goods_receipt_discrepancy',
  'goods_receipt_package_weight',
  'gate_pass',
];

describe('purchasing row level security', () => {
  it('PUR-T02 TC9 embeds the branch policy from platform/tenancy for every table', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of branchTables) {
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'purchasing', table, ownership: 'branch' }),
      );
    }
  });
});
