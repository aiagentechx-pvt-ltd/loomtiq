import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  numeric,
  type PgColumn,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, unitCodeCheck } from './check-sql';
import { expectedReceipt, expectedReceiptLine, purchasing } from './schema';

/** A weight is both null or both set, and a set value is above zero with a unit code. */
function weightChecks(name: string, value: PgColumn, unit: PgColumn) {
  return [
    check(`expected_receipt_unit_${name}_pair_chk`, sql`(${value} is null) = (${unit} is null)`),
    check(`expected_receipt_unit_${name}_chk`, sql`${value} > 0`),
    check(`expected_receipt_unit_${name}_unit_chk`, unitCodeCheck(sql`${unit}`)),
  ];
}

/** One package the supplier declared on an expected receipt line. `packageCode` is made by loomtiq; `label` is the supplier's own number. */
export const expectedReceiptUnit = purchasing.table(
  'expected_receipt_unit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    expectedReceiptId: uuid('expected_receipt_id').notNull(),
    expectedReceiptLineId: uuid('expected_receipt_line_id').notNull(),
    packageCode: text('package_code').notNull(),
    label: text('label').notNull(),
    typeKey: text('type_key').notNull(),
    lotCode: text('lot_code'),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    netWeightValue: quantityColumn('net_weight_value'),
    netWeightUnit: text('net_weight_unit'),
    grossWeightValue: quantityColumn('gross_weight_value'),
    grossWeightUnit: text('gross_weight_unit'),
  },
  (table) => [
    unique('expected_receipt_unit_tenant_branch_id_uk').on(
      table.tenantId,
      table.branchId,
      table.id,
    ),
    unique('expected_receipt_unit_label_uk').on(
      table.tenantId,
      table.expectedReceiptId,
      table.label,
    ),
    uniqueIndex('expected_receipt_unit_package_code_uidx').on(table.tenantId, table.packageCode),
    foreignKey({
      name: 'expected_receipt_unit_receipt_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptId],
      foreignColumns: [expectedReceipt.tenantId, expectedReceipt.branchId, expectedReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'expected_receipt_unit_line_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptLineId],
      foreignColumns: [
        expectedReceiptLine.tenantId,
        expectedReceiptLine.branchId,
        expectedReceiptLine.id,
      ],
    }).onDelete('restrict'),
    check('expected_receipt_unit_quantity_chk', sql`${table.quantityValue} > 0`),
    check('expected_receipt_unit_unit_chk', unitCodeCheck(sql`${table.quantityUnit}`)),
    ...weightChecks('net_weight', table.netWeightValue, table.netWeightUnit),
    ...weightChecks('gross_weight', table.grossWeightValue, table.grossWeightUnit),
  ],
);

/** One supplier-declared value of one package: exactly one typed value column is set (ADR-0028 D2). */
export const expectedReceiptUnitAttribute = purchasing.table(
  'expected_receipt_unit_attribute',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    expectedReceiptUnitId: uuid('expected_receipt_unit_id').notNull(),
    attributeCode: text('attribute_code').notNull(),
    valueText: text('value_text'),
    valueDecimal: numeric('value_decimal', { precision: 20, scale: 6, mode: 'string' }),
    /** Goes with `valueDecimal` only. */
    valueUnit: text('value_unit'),
    valueDate: date('value_date', { mode: 'string' }),
    valueBool: boolean('value_bool'),
    source: text('source').notNull(),
  },
  (table) => [
    unique('expected_receipt_unit_attribute_uk').on(
      table.tenantId,
      table.expectedReceiptUnitId,
      table.attributeCode,
    ),
    foreignKey({
      name: 'expected_receipt_unit_attribute_unit_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptUnitId],
      foreignColumns: [
        expectedReceiptUnit.tenantId,
        expectedReceiptUnit.branchId,
        expectedReceiptUnit.id,
      ],
    }).onDelete('restrict'),
    check(
      'expected_receipt_unit_attribute_one_value_chk',
      sql`num_nonnulls(${table.valueText}, ${table.valueDecimal}, ${table.valueDate}, ${table.valueBool}) = 1`,
    ),
    check(
      'expected_receipt_unit_attribute_unit_chk',
      sql`${table.valueUnit} is null or (${table.valueDecimal} is not null and ${unitCodeCheck(sql`${table.valueUnit}`)})`,
    ),
    check(
      'expected_receipt_unit_attribute_source_chk',
      checkInList(sql`${table.source}`, ['supplier']),
    ),
  ],
);
