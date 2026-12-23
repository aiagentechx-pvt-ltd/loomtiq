import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  foreignKey,
  index,
  type PgColumn,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { gateCheckKeys, inventoryReadLimits } from '@loomtiq/contracts';
import { moduleSchema, standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';

/**
 * Postgres schema gate: vehicles at the gate.
 * Ids of other modules (expected receipt) are checked ids, not foreign keys.
 */
export const gate = moduleSchema('gate');

/** Named so gate-in can tell this violation from any other unique one. */
export const EXPECTED_RECEIPT_ON_SITE_INDEX = 'gate_visit_expected_receipt_on_site_uidx';

/** A weight is both null or both set, and a set value is above zero with a unit code. */
function weightChecks(name: string, value: PgColumn, unit: PgColumn) {
  const unitCodePattern = `^[A-Za-z0-9]{1,${inventoryReadLimits.unitCodeLength}}$`;
  return [
    check(`gate_visit_${name}_pair_chk`, sql`(${value} is null) = (${unit} is null)`),
    check(`gate_visit_${name}_chk`, sql`${value} > 0`),
    check(`gate_visit_${name}_unit_chk`, sql`${unit} ~ ${sql.raw(`'${unitCodePattern}'`)}`),
  ];
}

/**
 * One vehicle's stay at the gate. A lifecycle record: the row is inserted at gate-in and changes
 * once, at gate-out (GATE-T03), when `gate_out_at` is set. Vehicle, driver, gate-in and the
 * details the guard records at gate-in never change.
 */
export const gateVisit = gate.table(
  'gate_visit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    vehicleRef: text('vehicle_ref').notNull(),
    driverName: text('driver_name').notNull(),
    gateInAt: timestamp('gate_in_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** Null while the vehicle is on site. */
    gateOutAt: timestamp('gate_out_at', { withTimezone: true, mode: 'date' }),
    /** Names kept as text so the screen shows them without a lookup. */
    recordedById: uuid('recorded_by_id').notNull(),
    recordedByName: text('recorded_by_name').notNull(),
    /** The details below are all optional: visits recorded before them have none. */
    driverPhone: text('driver_phone'),
    containerRef: text('container_ref'),
    sealRef: text('seal_ref'),
    invoiceRef: text('invoice_ref'),
    deliveryNoteRef: text('delivery_note_ref'),
    /** The weighbridge reading at gate-in, and the gross weight the invoice states. */
    grossWeightValue: quantityColumn('gross_weight_value'),
    grossWeightUnit: text('gross_weight_unit'),
    invoiceGrossWeightValue: quantityColumn('invoice_gross_weight_value'),
    invoiceGrossWeightUnit: text('invoice_gross_weight_unit'),
  },
  (table) => [
    unique('gate_visit_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    // Visits that left stay in the table for good, so the on-site list needs an index without them.
    index('gate_visit_on_site_idx')
      .on(
        table.tenantId,
        table.branchId,
        table.gateInAt.desc().nullsFirst(),
        table.id.desc().nullsFirst(),
      )
      .where(sql`${table.gateOutAt} is null`),
    check(
      'gate_visit_gate_out_chk',
      sql`${table.gateOutAt} is null or ${table.gateOutAt} >= ${table.gateInAt}`,
    ),
    ...weightChecks('gross_weight', table.grossWeightValue, table.grossWeightUnit),
    ...weightChecks(
      'invoice_gross_weight',
      table.invoiceGrossWeightValue,
      table.invoiceGrossWeightUnit,
    ),
  ],
);

/**
 * An expected receipt a visit brings. `on_site` is true until the visit's gate-out, and the partial
 * unique index lets one expected receipt be on only one visit that has not left.
 */
export const gateVisitExpectedReceipt = gate.table(
  'gate_visit_expected_receipt',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateVisitId: uuid('gate_visit_id').notNull(),
    /** Owner: purchasing.expected_receipt.id (ADR-0016). Checked through the host's port, not a foreign key. */
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    onSite: boolean('on_site').notNull().default(true),
  },
  (table) => [
    unique('gate_visit_expected_receipt_uk').on(
      table.tenantId,
      table.gateVisitId,
      table.expectedReceiptId,
    ),
    uniqueIndex(EXPECTED_RECEIPT_ON_SITE_INDEX)
      .on(table.tenantId, table.expectedReceiptId)
      .where(sql`${table.onSite}`),
    index('gate_visit_expected_receipt_receipt_idx').on(table.tenantId, table.expectedReceiptId),
    foreignKey({
      name: 'gate_visit_expected_receipt_visit_fk',
      columns: [table.tenantId, table.branchId, table.gateVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
  ],
);

const checkKeyList = gateCheckKeys.map((key) => `'${key}'`).join(', ');

/** One security check the guard answered at gate-in. Written once with the visit, never updated. */
export const gateVisitCheck = gate.table(
  'gate_visit_check',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateVisitId: uuid('gate_visit_id').notNull(),
    checkKey: text('check_key').notNull(),
    passed: boolean('passed').notNull(),
  },
  (table) => [
    unique('gate_visit_check_uk').on(table.tenantId, table.gateVisitId, table.checkKey),
    check('gate_visit_check_key_chk', sql`${table.checkKey} in (${sql.raw(checkKeyList)})`),
    foreignKey({
      name: 'gate_visit_check_visit_fk',
      columns: [table.tenantId, table.branchId, table.gateVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
  ],
);

/** One photo of a visit. The file itself is attached to the visit through `platform/files`. */
export const gateVisitPhoto = gate.table(
  'gate_visit_photo',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    gateVisitId: uuid('gate_visit_id').notNull(),
    /** Owner: files.attachment.id. A checked id, not a foreign key. */
    attachmentId: uuid('attachment_id').notNull(),
  },
  (table) => [
    unique('gate_visit_photo_uk').on(table.tenantId, table.gateVisitId, table.attachmentId),
    foreignKey({
      name: 'gate_visit_photo_visit_fk',
      columns: [table.tenantId, table.branchId, table.gateVisitId],
      foreignColumns: [gateVisit.tenantId, gateVisit.branchId, gateVisit.id],
    }).onDelete('restrict'),
  ],
);
