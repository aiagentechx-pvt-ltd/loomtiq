/**
 * Which rows a supplier session may see in each purchasing table (ADR-0031 D4).
 * `supplierWrites` is what a supplier session may change: `all` its own rows, `lock` them
 * for update without changing them (the submit path locks order lines), or `none`.
 */
export type SupplierWrites = 'all' | 'lock' | 'none';

export type PartyScope =
  | { table: string; kind: 'own'; supplierWrites: SupplierWrites }
  | {
      table: string;
      kind: 'follows';
      /** The parent table and the column of this table that holds the parent's id. */
      parent: string;
      foreignKey: string;
      supplierWrites: SupplierWrites;
    }
  | { table: string; kind: 'closed' };

export const partyScopes: readonly PartyScope[] = [
  { table: 'purchase_order', kind: 'own', supplierWrites: 'none' },
  {
    table: 'purchase_order_line',
    kind: 'follows',
    parent: 'purchase_order',
    foreignKey: 'purchase_order_id',
    supplierWrites: 'lock',
  },
  { table: 'expected_receipt', kind: 'own', supplierWrites: 'all' },
  {
    table: 'expected_receipt_line',
    kind: 'follows',
    parent: 'expected_receipt',
    foreignKey: 'expected_receipt_id',
    supplierWrites: 'all',
  },
  {
    table: 'expected_receipt_unit',
    kind: 'follows',
    parent: 'expected_receipt',
    foreignKey: 'expected_receipt_id',
    supplierWrites: 'all',
  },
  {
    table: 'expected_receipt_unit_attribute',
    kind: 'follows',
    parent: 'expected_receipt_unit',
    foreignKey: 'expected_receipt_unit_id',
    supplierWrites: 'all',
  },
  {
    table: 'gate_pass',
    kind: 'follows',
    parent: 'expected_receipt',
    foreignKey: 'expected_receipt_id',
    supplierWrites: 'all',
  },
  { table: 'goods_receipt', kind: 'own', supplierWrites: 'none' },
  {
    table: 'goods_receipt_line',
    kind: 'follows',
    parent: 'goods_receipt',
    foreignKey: 'goods_receipt_id',
    supplierWrites: 'none',
  },
  { table: 'goods_receipt_discrepancy', kind: 'closed' },
  { table: 'goods_receipt_discrepancy_photo', kind: 'closed' },
  { table: 'goods_receipt_unloading_event', kind: 'closed' },
  { table: 'supplier_waiting_terms', kind: 'closed' },
  { table: 'goods_receipt_waiting_charge', kind: 'closed' },
  { table: 'goods_receipt_package_weight', kind: 'closed' },
  { table: 'goods_receipt_pallet', kind: 'closed' },
  { table: 'goods_receipt_received_unit', kind: 'closed' },
  { table: 'goods_receipt_received_unit_attribute', kind: 'closed' },
  { table: 'goods_receipt_pallet_closure', kind: 'closed' },
  { table: 'goods_receipt_package_issue', kind: 'closed' },
  { table: 'expected_receipt_line_closure', kind: 'closed' },
  {
    table: 'expected_receipt_line_progress',
    kind: 'follows',
    parent: 'expected_receipt',
    foreignKey: 'expected_receipt_id',
    supplierWrites: 'none',
  },
  { table: 'supplier_claim', kind: 'closed' },
  { table: 'supplier_claim_entry', kind: 'closed' },
  { table: 'goods_receipt_claim_replacement', kind: 'closed' },
];
