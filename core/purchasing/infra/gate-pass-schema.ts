import { sql } from 'drizzle-orm';
import { check, foreignKey, text, timestamp, unique, uniqueIndex, uuid } from 'drizzle-orm/pg-core';
import { gateLimits, inventoryCommandLimits, submitterKinds } from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList } from './check-sql';
import { expectedReceipt, purchasing } from './schema';

/** "gp-" and a 36-character UUID. */
const PASS_CODE_LENGTH = 39;

/** The pass a supplier's vehicle shows at the gate: one per expected receipt in this phase. `passCode` is what the QR holds. */
export const gatePass = purchasing.table(
  'gate_pass',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    number: text('number').notNull(),
    passCode: text('pass_code').notNull(),
    vehicleRef: text('vehicle_ref').notNull(),
    driverName: text('driver_name').notNull(),
    sealRef: text('seal_ref'),
    issuedByKind: text('issued_by_kind').notNull(),
    issuedById: uuid('issued_by_id').notNull(),
    issuedByName: text('issued_by_name').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true, mode: 'date' }).notNull(),
  },
  (table) => [
    unique('gate_pass_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    uniqueIndex('gate_pass_expected_receipt_uidx').on(table.tenantId, table.expectedReceiptId),
    uniqueIndex('gate_pass_tenant_number_uidx').on(table.tenantId, table.number),
    uniqueIndex('gate_pass_tenant_pass_code_uidx').on(table.tenantId, table.passCode),
    foreignKey({
      name: 'gate_pass_expected_receipt_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptId],
      foreignColumns: [expectedReceipt.tenantId, expectedReceipt.branchId, expectedReceipt.id],
    }).onDelete('restrict'),
    check(
      'gate_pass_pass_code_chk',
      sql`${table.passCode} = lower(${table.passCode}) and char_length(${table.passCode}) = ${sql.raw(String(PASS_CODE_LENGTH))}`,
    ),
    check(
      'gate_pass_vehicle_ref_chk',
      sql`char_length(${table.vehicleRef}) between 1 and ${sql.raw(String(gateLimits.vehicleRefLength))}`,
    ),
    check(
      'gate_pass_driver_name_chk',
      sql`char_length(${table.driverName}) between 1 and ${sql.raw(String(gateLimits.driverNameLength))}`,
    ),
    check(
      'gate_pass_seal_ref_chk',
      sql`${table.sealRef} is null or char_length(${table.sealRef}) between 1 and ${sql.raw(String(inventoryCommandLimits.referenceLength))}`,
    ),
    check('gate_pass_issued_by_kind_chk', checkInList(sql`${table.issuedByKind}`, submitterKinds)),
  ],
);
