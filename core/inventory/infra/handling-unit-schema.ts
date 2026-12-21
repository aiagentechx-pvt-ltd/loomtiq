import { sql, type SQL } from 'drizzle-orm';
import { check, foreignKey, index, text, unique, uuid } from 'drizzle-orm/pg-core';
import { inventoryCommandLimits } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { inventory } from './inventory-pg';

/**
 * A roll, carton, pallet or other physical carrier. Its code is unique in the
 * tenant. `type_key` matches the pack; nesting uses `parent_handling_unit_id`.
 * `branch_id` names `org.branch` (checked id, not a foreign key): the unit sits in one
 * branch, set when it is made and never updated here.
 */
export const handlingUnit = inventory.table(
  'handling_unit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    code: text('code').notNull(),
    /** Lower-cased code the database keeps; scans match it because row-level security will not use an index on `lower(code)`. */
    codeFolded: text('code_folded').generatedAlwaysAs((): SQL => sql`lower(${handlingUnit.code})`),
    typeKey: text('type_key').notNull(),
    parentHandlingUnitId: uuid('parent_handling_unit_id'),
  },
  (table) => [
    unique('handling_unit_tenant_id_uk').on(table.tenantId, table.id),
    unique('handling_unit_tenant_code_uk').on(table.tenantId, table.code),
    foreignKey({
      name: 'handling_unit_parent_fk',
      columns: [table.tenantId, table.parentHandlingUnitId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('restrict'),
    index('handling_unit_tenant_parent_idx').on(table.tenantId, table.parentHandlingUnitId),
    index('handling_unit_tenant_branch_idx').on(table.tenantId, table.branchId),
    index('handling_unit_tenant_code_folded_idx').on(table.tenantId, table.codeFolded),
    check(
      'handling_unit_code_chk',
      sql`char_length(${table.code}) between 1 and ${sql.raw(String(inventoryCommandLimits.referenceLength))}`,
    ),
    check(
      'handling_unit_type_key_chk',
      sql`${table.typeKey} ~ '^[a-z0-9_]{1,${sql.raw(String(inventoryCommandLimits.codeLength))}}$'`,
    ),
    check(
      'handling_unit_parent_not_self_chk',
      sql`${table.parentHandlingUnitId} is null or ${table.parentHandlingUnitId} <> ${table.id}`,
    ),
  ],
);
