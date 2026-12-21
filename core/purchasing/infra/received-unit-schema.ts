import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  numeric,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import { standardColumns, uuidV7PrimaryKey } from '@loomtiq/db';
import { quantityColumn } from '@loomtiq/quantity/columns';
import { branchScopeColumns } from '@loomtiq/tenancy';
import { checkInList, unitCodeCheck } from './check-sql';
import { expectedReceiptUnit } from './declared-package-schema';
import { goodsReceipt, purchasing } from './schema';

/** Append-only: a pallet opened on a goods receipt. `code` is unique on the receipt. Listed in `migration.json` so the app role cannot update or delete it. */
export const goodsReceiptPallet = purchasing.table(
  'goods_receipt_pallet',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    code: text('code').notNull(),
    typeKey: text('type_key').notNull(),
    openedAt: timestamp('opened_at', { withTimezone: true, mode: 'date' }).notNull(),
    /** The name is kept as text so the screen shows it without a lookup. */
    openedById: uuid('opened_by_id').notNull(),
    openedByName: text('opened_by_name').notNull(),
  },
  (table) => [
    unique('goods_receipt_pallet_tenant_branch_id_uk').on(table.tenantId, table.branchId, table.id),
    unique('goods_receipt_pallet_code_uk').on(table.tenantId, table.goodsReceiptId, table.code),
    unique('goods_receipt_pallet_receipt_id_uk').on(
      table.tenantId,
      table.branchId,
      table.goodsReceiptId,
      table.id,
    ),
    foreignKey({
      name: 'goods_receipt_pallet_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
  ],
);

/** Append-only: one received unit per declared package per goods receipt, on one pallet. It has no link to a goods receipt line. */
export const goodsReceiptReceivedUnit = purchasing.table(
  'goods_receipt_received_unit',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptId: uuid('goods_receipt_id').notNull(),
    expectedReceiptUnitId: uuid('expected_receipt_unit_id').notNull(),
    goodsReceiptPalletId: uuid('goods_receipt_pallet_id').notNull(),
    code: text('code').notNull(),
    typeKey: text('type_key').notNull(),
    quantityValue: quantityColumn('quantity_value').notNull(),
    quantityUnit: text('quantity_unit').notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true, mode: 'date' }).notNull(),
    receivedById: uuid('received_by_id').notNull(),
    receivedByName: text('received_by_name').notNull(),
  },
  (table) => [
    unique('goods_receipt_received_unit_tenant_branch_id_uk').on(
      table.tenantId,
      table.branchId,
      table.id,
    ),
    unique('goods_receipt_received_unit_package_uk').on(
      table.tenantId,
      table.goodsReceiptId,
      table.expectedReceiptUnitId,
    ),
    index('goods_receipt_received_unit_pallet_idx').on(table.tenantId, table.goodsReceiptPalletId),
    foreignKey({
      name: 'goods_receipt_received_unit_receipt_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId],
      foreignColumns: [goodsReceipt.tenantId, goodsReceipt.branchId, goodsReceipt.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'goods_receipt_received_unit_package_fk',
      columns: [table.tenantId, table.branchId, table.expectedReceiptUnitId],
      foreignColumns: [
        expectedReceiptUnit.tenantId,
        expectedReceiptUnit.branchId,
        expectedReceiptUnit.id,
      ],
    }).onDelete('restrict'),
    foreignKey({
      name: 'goods_receipt_received_unit_pallet_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptId, table.goodsReceiptPalletId],
      foreignColumns: [
        goodsReceiptPallet.tenantId,
        goodsReceiptPallet.branchId,
        goodsReceiptPallet.goodsReceiptId,
        goodsReceiptPallet.id,
      ],
    }).onDelete('restrict'),
    check('goods_receipt_received_unit_quantity_chk', sql`${table.quantityValue} > 0`),
    check('goods_receipt_received_unit_unit_chk', unitCodeCheck(sql`${table.quantityUnit}`)),
  ],
);

/** Append-only: one measured value of one received unit; exactly one typed value column is set. */
export const goodsReceiptReceivedUnitAttribute = purchasing.table(
  'goods_receipt_received_unit_attribute',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptReceivedUnitId: uuid('goods_receipt_received_unit_id').notNull(),
    attributeCode: text('attribute_code').notNull(),
    /** Always `measured`: what was seen at the dock, not what the supplier declared. */
    source: text('source').notNull(),
    valueText: text('value_text'),
    valueDecimal: numeric('value_decimal', { precision: 20, scale: 6, mode: 'string' }),
    /** Goes with `valueDecimal` only. */
    valueUnit: text('value_unit'),
    valueDate: date('value_date', { mode: 'string' }),
    valueBool: boolean('value_bool'),
  },
  (table) => [
    unique('goods_receipt_received_unit_attribute_uk').on(
      table.tenantId,
      table.goodsReceiptReceivedUnitId,
      table.attributeCode,
    ),
    foreignKey({
      name: 'goods_receipt_received_unit_attribute_unit_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptReceivedUnitId],
      foreignColumns: [
        goodsReceiptReceivedUnit.tenantId,
        goodsReceiptReceivedUnit.branchId,
        goodsReceiptReceivedUnit.id,
      ],
    }).onDelete('restrict'),
    check(
      'goods_receipt_received_unit_attribute_one_value_chk',
      sql`num_nonnulls(${table.valueText}, ${table.valueDecimal}, ${table.valueDate}, ${table.valueBool}) = 1`,
    ),
    check(
      'goods_receipt_received_unit_attribute_unit_chk',
      sql`${table.valueUnit} is null or (${table.valueDecimal} is not null and ${unitCodeCheck(sql`${table.valueUnit}`)})`,
    ),
    check(
      'goods_receipt_received_unit_attribute_source_chk',
      checkInList(sql`${table.source}`, ['measured']),
    ),
  ],
);

/** Append-only: the moment a pallet was closed. A pallet has at most one. */
export const goodsReceiptPalletClosure = purchasing.table(
  'goods_receipt_pallet_closure',
  {
    id: uuidV7PrimaryKey(),
    ...standardColumns(),
    ...branchScopeColumns(),
    goodsReceiptPalletId: uuid('goods_receipt_pallet_id').notNull(),
    closedAt: timestamp('closed_at', { withTimezone: true, mode: 'date' }).notNull(),
    closedById: uuid('closed_by_id').notNull(),
    closedByName: text('closed_by_name').notNull(),
  },
  (table) => [
    unique('goods_receipt_pallet_closure_pallet_uk').on(table.tenantId, table.goodsReceiptPalletId),
    foreignKey({
      name: 'goods_receipt_pallet_closure_pallet_fk',
      columns: [table.tenantId, table.branchId, table.goodsReceiptPalletId],
      foreignColumns: [
        goodsReceiptPallet.tenantId,
        goodsReceiptPallet.branchId,
        goodsReceiptPallet.id,
      ],
    }).onDelete('restrict'),
  ],
);
