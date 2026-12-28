import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  numeric,
  type PgColumn,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  beyondToleranceResults,
  inventoryCommandLimits,
  packageIssueLimits,
  packageWeightResults,
} from '@loomtiq/contracts';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, unitCodeCheck } from './check-sql';
import { expectedReceipt, expectedReceiptLine, goodsReceipt, purchasing } from './schema';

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

const weighingPercent = (name: string) =>
  numeric(name, { precision: 20, scale: 6, mode: 'string' });

/** Append-only: one row per weighing of a declared package on a goods receipt; the latest counts. Listed in `migration.json` so the app role cannot update or delete it. */
export const goodsReceiptPackageWeight = purchasing.table(
  'goods_receipt_package_weight',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    expectedReceiptUnitId: uuid('expected_receipt_unit_id').notNull(),
    grossWeightValue: quantityColumn('gross_weight_value').notNull(),
    grossWeightUnit: text('gross_weight_unit').notNull(),
    /** The declared weight and tolerance in force when weighed, kept so the result reads the same later. Null when not checked. */
    declaredGrossWeightValue: quantityColumn('declared_gross_weight_value'),
    declaredGrossWeightUnit: text('declared_gross_weight_unit'),
    overPercent: weighingPercent('over_percent'),
    underPercent: weighingPercent('under_percent'),
    result: text('result', { enum: packageWeightResults }).notNull(),
    /** Only for a weight beyond tolerance. */
    reasonCode: text('reason_code'),
    weighedAt: timestamp('weighed_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** The name is kept as text so the screen shows it without a lookup. */
    weighedById: uuid('weighed_by_id').notNull(),
    weighedByName: text('weighed_by_name').notNull(),
  },
  (table) => [
    index('goods_receipt_package_weight_package_idx').on(
      table.tenantId,
      table.goodsReceiptId,
      table.expectedReceiptUnitId,
    ),
    foreignKey({
      name: 'goods_receipt_package_weight_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'goods_receipt_package_weight_unit_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptUnitId],
      foreignColumns: [
        expectedReceiptUnit.tenantId,
        expectedReceiptUnit.branchId,
        expectedReceiptUnit.id,
      ],
    }).onDelete('restrict'),
    check('goods_receipt_package_weight_gross_chk', sql`${table.grossWeightValue} > 0`),
    check(
      'goods_receipt_package_weight_gross_unit_chk',
      unitCodeCheck(sql`${table.grossWeightUnit}`),
    ),
    check(
      'goods_receipt_package_weight_declared_pair_chk',
      sql`(${table.declaredGrossWeightValue} is null) = (${table.declaredGrossWeightUnit} is null)`,
    ),
    check(
      'goods_receipt_package_weight_declared_chk',
      sql`${table.declaredGrossWeightValue} is null or ${table.declaredGrossWeightValue} > 0`,
    ),
    check(
      'goods_receipt_package_weight_declared_unit_chk',
      sql`${table.declaredGrossWeightUnit} is null or ${table.declaredGrossWeightUnit} = ${table.grossWeightUnit}`,
    ),
    check(
      'goods_receipt_package_weight_percent_pair_chk',
      sql`(${table.overPercent} is null) = (${table.underPercent} is null)`,
    ),
    check(
      'goods_receipt_package_weight_percent_chk',
      sql`(${table.overPercent} is null or ${table.overPercent} >= 0) and (${table.underPercent} is null or ${table.underPercent} >= 0)`,
    ),
    check(
      'goods_receipt_package_weight_result_chk',
      checkInList(sql`${table.result}`, packageWeightResults),
    ),
    check(
      'goods_receipt_package_weight_not_checked_chk',
      sql`(${table.result} = 'not_checked') = (${table.overPercent} is null or ${table.declaredGrossWeightValue} is null)`,
    ),
    check(
      'goods_receipt_package_weight_reason_chk',
      sql`${table.reasonCode} is null or (char_length(${table.reasonCode}) between 1 and 40 and ${checkInList(sql`${table.result}`, beyondToleranceResults)})`,
    ),
  ],
);

/** Append-only: one row per issue a receiver saw on a declared package of a goods receipt. Listed in `migration.json` so the app role cannot update or delete it. */
export const goodsReceiptPackageIssue = purchasing.table(
  'goods_receipt_package_issue',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    expectedReceiptUnitId: uuid('expected_receipt_unit_id').notNull(),
    /** From the edition's package issue reasons when it was flagged. */
    reasonCode: text('reason_code').notNull(),
    /** Owner: files.attachment.id. */
    photoAttachmentIds: uuid('photo_attachment_ids').array().notNull(),
    flaggedAt: timestamp('flagged_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** The name is kept as text so the screen shows it without a lookup. */
    flaggedById: uuid('flagged_by_id').notNull(),
    flaggedByName: text('flagged_by_name').notNull(),
  },
  (table) => [
    index('goods_receipt_package_issue_receipt_idx').on(table.tenantId, table.goodsReceiptId),
    foreignKey({
      name: 'goods_receipt_package_issue_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'goods_receipt_package_issue_unit_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptUnitId],
      foreignColumns: [
        expectedReceiptUnit.tenantId,
        expectedReceiptUnit.branchId,
        expectedReceiptUnit.id,
      ],
    }).onDelete('restrict'),
    check(
      'goods_receipt_package_issue_reason_chk',
      sql`char_length(${table.reasonCode}) between 1 and ${sql.raw(String(inventoryCommandLimits.codeLength))}`,
    ),
    check(
      'goods_receipt_package_issue_photos_chk',
      sql`cardinality(${table.photoAttachmentIds}) <= ${sql.raw(String(packageIssueLimits.photosPerIssueMax))}`,
    ),
  ],
);
