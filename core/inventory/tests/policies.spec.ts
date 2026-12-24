import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';

const folder = join(process.cwd(), 'infra/migrations');

function readMigrations(): string {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.sql'))
    .map((name) => readFileSync(join(folder, name), 'utf8'))
    .join('\n');
}
const tenantTables = ['item_copy', 'item_variant_copy'];

describe('inventory row level security', () => {
  it('INV-T11 TC14 embeds the tenant policy from platform/tenancy', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of tenantTables) {
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'inventory', table, ownership: 'tenant' }),
      );
    }
  });

  it('INV-T11b TC9 embeds the branch policy for location', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'location', ownership: 'branch' }),
    );
  });

  it('INV-T12 TC10 embeds the branch policy for stock_key', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'stock_key', ownership: 'branch' }),
    );
  });

  it('INV-T12b TC8 embeds the branch policy for balance', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'balance', ownership: 'branch' }),
    );
  });

  it('INV-T13 TC10 embeds policies for movement, movement_line and tracking_policy', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'movement', ownership: 'branch' }),
    );
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'movement_line', ownership: 'branch' }),
    );
    expect(sql).toContain(
      rowLevelSecuritySql({
        schema: 'inventory',
        table: 'tracking_policy',
        ownership: 'tenant',
      }),
    );
  });

  it('MRI-T03 TC7 embeds the branch policy for material_request and material_request_line', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    expect(sql).toContain(
      rowLevelSecuritySql({
        schema: 'inventory',
        table: 'material_request',
        ownership: 'branch',
      }),
    );
    expect(sql).toContain(
      rowLevelSecuritySql({
        schema: 'inventory',
        table: 'material_request_line',
        ownership: 'branch',
      }),
    );
  });

  it('MRI-T04 TC5 embeds the branch policy for reservation', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    expect(sql).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'reservation', ownership: 'branch' }),
    );
  });

  it('CNT-T01 TC6 embeds the branch policy for the four stock count tables', () => {
    const sql = readdirSync(folder)
      .filter((name) => name.endsWith('.sql'))
      .map((name) => readFileSync(join(folder, name), 'utf8'))
      .join('\n');
    for (const table of [
      'stock_count',
      'stock_count_location',
      'stock_count_item',
      'stock_count_line',
    ]) {
      expect(sql).toContain(
        rowLevelSecuritySql({ schema: 'inventory', table, ownership: 'branch' }),
      );
    }
  });

  it('INV-M2-T08 TC6 embeds the tenant policy for lot and attribute_value', () => {
    const migrations = readMigrations();
    expect(migrations).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'lot', ownership: 'tenant' }),
    );
    expect(migrations).toContain(
      rowLevelSecuritySql({
        schema: 'inventory',
        table: 'attribute_value',
        ownership: 'tenant',
      }),
    );
  });

  it('INV-M2-T10 TC4 embeds the tenant policy for handling_unit', () => {
    const migrations = readMigrations();
    expect(migrations).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'handling_unit', ownership: 'tenant' }),
    );
  });

  it('#489 INT-T05 TC6 embeds the branch policy for outbox_event', () => {
    expect(readMigrations()).toContain(
      rowLevelSecuritySql({ schema: 'inventory', table: 'outbox_event', ownership: 'branch' }),
    );
  });

  it('#1337 TC7 lets the application delete outbox events but not change them or empty the table', () => {
    const migration: unknown = JSON.parse(
      readFileSync(join(process.cwd(), 'infra/migration.json'), 'utf8'),
    );
    expect(migration).toMatchObject({ prunableTables: ['outbox_event'] });
    const sql = readMigrations();
    for (const trigger of ['outbox_event_no_update', 'outbox_event_append_only_truncate']) {
      expect(sql).toContain(`create trigger "${trigger}"`);
      expect(sql).not.toContain(`drop trigger "${trigger}"`);
    }
  });
});
