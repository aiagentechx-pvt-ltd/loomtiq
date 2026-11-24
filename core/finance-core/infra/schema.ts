import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { companyScopeColumns } from '@loomtiq/tenancy';

/** Postgres schema finance_core. Account groups, ledgers and parties. */
export const financeCore = moduleSchema('finance_core');

/**
 * An account group. Company-owned. The number has seven digits and its first
 * digit is the classification; the classification is also stored, and read from its own column.
 * The four classifications themselves are not rows: a top-level group has no parent.
 */
export const accountGroup = financeCore.table(
  'account_group',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...companyScopeColumns(),
    number: text('number').notNull(),
    name: text('name').notNull(),
    classification: text('classification').notNull(),
    groupType: text('group_type').notNull(),
    parentId: uuid('parent_id'),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('account_group_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('account_group_company_number_uidx').on(
      table.tenantId,
      table.companyId,
      table.number,
    ),
    index('account_group_company_parent_idx').on(table.tenantId, table.companyId, table.parentId),
    foreignKey({
      name: 'account_group_parent_fk',
      columns: [table.tenantId, table.parentId],
      foreignColumns: [table.tenantId, table.id],
    }).onDelete('restrict'),
    check('account_group_number_chk', sql`${table.number} ~ '^[1-4][0-9]{6}$'`),
    check('account_group_classification_chk', sql`${table.classification} in ('1', '2', '3', '4')`),
    check(
      'account_group_type_chk',
      sql`(${table.groupType}, ${table.classification}) in (('DI', '1'), ('II', '1'), ('DE', '2'), ('IE', '2'), ('LG', '3'), ('AG', '4'))`,
    ),
    check('account_group_name_chk', sql`char_length(btrim(${table.name})) between 1 and 200`),
  ],
);

/** A general ledger (ten digits) or a control account (nine digits). */
export const ledger = financeCore.table(
  'ledger',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...companyScopeColumns(),
    kind: text('kind').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    groupId: uuid('group_id').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('ledger_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('ledger_company_code_uidx').on(table.tenantId, table.companyId, table.code),
    index('ledger_company_group_idx').on(table.tenantId, table.companyId, table.groupId),
    foreignKey({
      name: 'ledger_group_fk',
      columns: [table.tenantId, table.groupId],
      foreignColumns: [accountGroup.tenantId, accountGroup.id],
    }).onDelete('restrict'),
    check('ledger_kind_chk', sql`${table.kind} in ('general', 'control')`),
    check(
      'ledger_code_chk',
      sql`(${table.kind} = 'general' and ${table.code} ~ '^[1-4][0-9]{9}$') or (${table.kind} = 'control' and ${table.code} ~ '^[1-4][0-9]{8}$')`,
    ),
    check('ledger_name_chk', sql`char_length(btrim(${table.name})) between 1 and 200`),
  ],
);

/** A sub-ledger under a control account: a creditor, debtor or associate. */
export const party = financeCore.table(
  'party',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...companyScopeColumns(),
    partyType: text('party_type').notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    controlAccountId: uuid('control_account_id').notNull(),
    active: boolean('active').notNull().default(true),
  },
  (table) => [
    unique('party_tenant_id_uk').on(table.tenantId, table.id),
    uniqueIndex('party_company_code_uidx').on(table.tenantId, table.companyId, table.code),
    index('party_company_control_idx').on(table.tenantId, table.companyId, table.controlAccountId),
    foreignKey({
      name: 'party_control_account_fk',
      columns: [table.tenantId, table.controlAccountId],
      foreignColumns: [ledger.tenantId, ledger.id],
    }).onDelete('restrict'),
    check('party_type_chk', sql`${table.partyType} in ('creditor', 'debtor', 'associate')`),
    check(
      'party_code_chk',
      sql`(${table.partyType} = 'creditor' and ${table.code} ~ '^C[0-9]{6}$') or (${table.partyType} = 'debtor' and ${table.code} ~ '^D[0-9]{6}$') or (${table.partyType} = 'associate' and ${table.code} ~ '^A[0-9]{6}$')`,
    ),
    check('party_name_chk', sql`char_length(btrim(${table.name})) between 1 and 200`),
  ],
);
