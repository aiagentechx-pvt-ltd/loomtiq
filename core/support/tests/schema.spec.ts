import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';
import { permissions } from '../domain';
import { postgresSchema } from '../domain/name';
import { support, ticket, ticketCounter, ticketHistory } from '../infra/schema';

const tables = { ticket, ticketHistory, ticketCounter };

const migration = readFileSync(
  resolve(__dirname, '../infra/migrations/0000_support_tickets.sql'),
  'utf8',
);

describe('support schema', () => {
  it('lives in the support schema', () => {
    expect(support.schemaName).toBe(postgresSchema);
  });

  it.each(Object.entries(tables))('%s has the tenant and the standard columns', (_name, table) => {
    const names = getTableConfig(table).columns.map((column) => column.name);
    expect(names).toEqual(
      expect.arrayContaining([
        'id',
        'tenant_id',
        'created_by',
        'created_at',
        'updated_by',
        'updated_at',
        'version',
      ]),
    );
    expect(getTableConfig(table).schema).toBe('support');
  });

  it.each(Object.values(tables).map((table) => getTableConfig(table).name))(
    'forces row-level security on %s with the platform policy text',
    (name) => {
      const sql = rowLevelSecuritySql({ schema: 'support', table: name, ownership: 'tenant' });
      expect(migration).toContain(sql);
    },
  );

  it('numbers are unique per tenant', () => {
    const indexes = getTableConfig(ticket).indexes.map((item) => item.config.name);
    expect(indexes).toContain('ticket_tenant_number_uidx');
  });
});

describe('support permissions', () => {
  it('registers the four keys the screen and the contract use', () => {
    const catalogue = new PermissionCatalogue();
    catalogue.register(permissions);
    expect(permissions.map(permissionKey).sort()).toEqual([
      'support.desk.edit',
      'support.desk.view',
      'support.tickets.save',
      'support.tickets.view',
    ]);
    expect(catalogue.list().every((item) => item.moduleLabel === 'Support')).toBe(true);
  });
});
