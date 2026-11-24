import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { rowLevelSecuritySql } from '@loomtiq/tenancy';
import { postgresSchema } from '../domain/name';
import {
  accessRequest,
  employee,
  employmentEvent,
  externalEventReceipt,
  workforce,
  separation,
} from '../infra/schema';

const tables = { employee, separation, employmentEvent, accessRequest, externalEventReceipt };

const migration = readFileSync(
  resolve(__dirname, '../infra/migrations/0000_hr_employee_master.sql'),
  'utf8',
);

describe('workforce schema', () => {
  it('lives in the workforce schema', () => {
    expect(workforce.schemaName).toBe(postgresSchema);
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
    expect(getTableConfig(table).schema).toBe('workforce');
  });

  it.each(Object.values(tables).map((table) => getTableConfig(table).name))(
    'forces row-level security on %s with the platform policy text',
    (name) => {
      const sql = rowLevelSecuritySql({ schema: 'workforce', table: name, ownership: 'tenant' });
      expect(migration).toContain(sql);
    },
  );

  it('keeps the employee code unique per tenant ignoring case', () => {
    const indexes = getTableConfig(employee).indexes.map((entry) => entry.config.name);
    expect(indexes).toContain('employee_tenant_code_lower_uidx');
    expect(indexes).toContain('employee_tenant_source_external_ref_uidx');
    expect(migration).toContain('lower("code")');
  });

  it('stores the company and the home branch as checked ids, with no cross-schema key', () => {
    expect(getTableConfig(employee).foreignKeys).toHaveLength(0);
    expect(migration).not.toMatch(/REFERENCES "org"/i);
    expect(migration).toContain('comment on column "workforce"."employee"."company_id"');
    expect(migration).toContain('comment on column "workforce"."employee"."home_branch_id"');
  });

  it('has no division column until the org hierarchy merge adds one', () => {
    const names = getTableConfig(employee).columns.map((column) => column.name);
    expect(names).not.toContain('division_id');
  });

  it('refuses deletes on every table and guards updates in the migration', () => {
    for (const name of ['employee', 'separation', 'employment_event', 'access_request']) {
      expect(migration).toContain(`create trigger "${name}_no_delete"`);
    }
    expect(migration).toContain('create trigger "external_event_receipt_no_delete"');
    expect(migration).toContain('create trigger "employment_event_guard_update"');
  });
});
