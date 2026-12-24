import * as contractsIndex from '../src/index';
import { purchasingCommandErrors } from '../src/purchasing-commands';
import { packingListErrors } from '../src/purchasing-import';
import {
  importPurchaseOrderResultSchema,
  importPurchaseOrderSchema,
  orderImportCommitResultSchema,
  orderImportErrors,
  orderImportLimits,
  orderImportPaths,
  orderImportRequiredFields,
  orderImportTemplateHeaders,
  purchaseOrderImportPreviewSchema,
  purchaseOrderImportSchema,
} from '../src/purchasing-order-import';
import {
  purchaseOrderDetailSchema,
  purchaseOrderListQuerySchema,
  purchaseOrderRowSchema,
  purchasingLimits,
} from '../src/purchasing-read';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const meters = { value: '120', unit: 'MTR' };
const importBody = {
  sourceSystemKey: 'oms',
  fileFormat: 'csv' as const,
  decimalSeparator: ',' as const,
  dateFormat: 'DD/MM/YYYY' as const,
};
const readyRow = {
  rowNumber: 2,
  orderNumber: 'PO-77',
  itemCode: 'FAB-1',
  quantity: meters,
  outcome: 'ready' as const,
  issues: [],
};
const previewOrder = {
  orderNumber: 'PO-77',
  supplier: { id, code: 'S1', name: 'Mill' },
  orderDate: '2026-12-08',
  lineCount: 1,
  outcome: 'new' as const,
  existingOrder: null,
};
const preview = {
  headers: ['Order number'],
  rows: [readyRow],
  missingValues: [{ field: 'unitPrice', rowNumbers: [2] }],
  unusedHeadings: ['Shade'],
  orders: [previewOrder],
  readyCount: 1,
  refusedCount: 0,
  newOrderCount: 1,
  alreadyArrivedCount: 0,
};
const orderCommand = {
  commandId: id,
  supplierId: id,
  orderDate: '2026-12-08',
  currency: 'EUR',
  note: null,
  source: { systemKey: 'oms', externalId: 'PO-77' },
  lines: [{ itemId: id, orderedQuantity: meters, expectedDate: null }],
};
const namedRef = { id, code: 'S1', name: 'Mill' };
const orderRow = {
  id,
  number: 'PO-77',
  revision: 1,
  version: 1,
  supplier: namedRef,
  orderDate: '2026-12-08',
  status: 'draft',
  receiptProgress: 'not_received',
  lineCount: 1,
  source: { systemKey: 'oms', externalId: 'PO-77' },
};

describe('purchase order import shapes', () => {
  it('#283 TC1 parses a well-formed file choice, preview, command and results', () => {
    expect(purchaseOrderImportSchema.safeParse(importBody).success).toBe(true);
    expect(purchaseOrderImportPreviewSchema.safeParse(preview).success).toBe(true);
    expect(importPurchaseOrderSchema.safeParse(orderCommand).success).toBe(true);
    expect(
      importPurchaseOrderResultSchema.safeParse({
        commandId: id,
        purchaseOrderId: id,
        number: 'P-1',
      }).success,
    ).toBe(true);
    expect(
      orderImportCommitResultSchema.safeParse({
        orders: [
          {
            orderNumber: 'PO-77',
            outcome: 'created',
            purchaseOrderId: id,
            number: 'P-1',
            issue: null,
          },
          {
            orderNumber: 'PO-78',
            outcome: 'refused',
            purchaseOrderId: null,
            number: null,
            issue: {
              code: 'item_unknown',
              field: 'itemCode',
              message: 'No item has this code.',
              value: 'X',
            },
          },
        ],
      }).success,
    ).toBe(true);
  });

  it('#283 TC1 refuses a number quantity', () => {
    expect(
      purchaseOrderImportPreviewSchema.safeParse({
        ...preview,
        rows: [{ ...readyRow, quantity: 120 }],
      }).success,
    ).toBe(false);
    expect(
      importPurchaseOrderSchema.safeParse({
        ...orderCommand,
        lines: [{ itemId: id, orderedQuantity: 120, expectedDate: null }],
      }).success,
    ).toBe(false);
  });

  it('#283 TC1 refuses the loomtiq source key and a missing source', () => {
    expect(
      purchaseOrderImportSchema.safeParse({ ...importBody, sourceSystemKey: 'loomtiq' }).success,
    ).toBe(false);
    expect(
      importPurchaseOrderSchema.safeParse({
        ...orderCommand,
        source: { systemKey: 'loomtiq', externalId: 'PO-77' },
      }).success,
    ).toBe(false);
    const { source: _source, ...withoutSource } = orderCommand;
    expect(importPurchaseOrderSchema.safeParse(withoutSource).success).toBe(false);
    expect(importPurchaseOrderSchema.safeParse({ ...orderCommand, source: null }).success).toBe(
      false,
    );
  });

  it('#283 TC1 names the required fields, headers, limits and paths', () => {
    expect(orderImportRequiredFields).not.toContain('currency');
    expect(orderImportTemplateHeaders.orderNumber).toBe('Order number');
    expect(orderImportLimits).toEqual({ fileBytesMax: 2_000_000, rowsMax: 2_000, ordersMax: 100 });
    expect(orderImportPaths.preview).toBe('/v1/purchasing/purchase-orders/import/preview');
    expect(contractsIndex.importPurchaseOrderSchema).toBe(importPurchaseOrderSchema);
  });
});

describe('purchase order import errors', () => {
  it('#283 TC2 repeats no code across the purchasing, packing-list and order-import lists', () => {
    const codes = [
      ...Object.values(purchasingCommandErrors),
      ...Object.values(packingListErrors),
      ...Object.values(orderImportErrors),
    ].map((error) => error.code);
    // The packing list reuses supplier_document_in_use from the purchasing list; no other pair shares a code.
    expect(codes.length - new Set(codes).size).toBe(1);
    const importCodes = Object.values(orderImportErrors).map((error) => error.code);
    expect(new Set(importCodes).size).toBe(importCodes.length);
  });

  it('#283 TC2 gives each error a lowercase code and a sentence', () => {
    for (const error of Object.values(orderImportErrors)) {
      expect(error.code).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(error.message).toMatch(/^[A-Z].*\.$/);
    }
  });
});

describe('purchase order source and search', () => {
  it('#283 TC3 accepts a source on the row and the detail', () => {
    expect(purchaseOrderRowSchema.safeParse(orderRow).success).toBe(true);
    expect(purchaseOrderRowSchema.safeParse({ ...orderRow, source: null }).success).toBe(true);
    expect(
      purchaseOrderDetailSchema.safeParse({
        ...orderRow,
        branch: { id, code: 'B1' },
        currency: null,
        note: null,
        lines: [],
        events: [],
      }).success,
    ).toBe(true);
  });

  it('#283 TC3 refuses a search longer than the limit', () => {
    const longest = 'a'.repeat(purchasingLimits.searchLengthMax);
    expect(purchaseOrderListQuerySchema.safeParse({ search: longest }).success).toBe(true);
    expect(purchaseOrderListQuerySchema.safeParse({ search: `${longest}a` }).success).toBe(false);
  });
});
