import {
  packingListErrors,
  purchasingCommandErrors,
  type PackingListMapping,
  type PackingListPreview,
  type PackingListRow,
} from '@loomtiq/contracts';
import { receivingSampleIds } from './purchasing-receiving-sample';

/** The memory API picks its sample preview by the name of the file it is given. */
export const packingListSampleFiles = {
  clean: 'packing-list-clean.csv',
  bad: 'packing-list-bad.csv',
  noWeights: 'packing-list-no-weights.csv',
  unusedHeadings: 'packing-list-unused-headings.csv',
  liveReceipt: 'packing-list-live-receipt.csv',
  mappingIncomplete: 'packing-list-mapping.csv',
} as const;

/** The command id a sample preview hands back; the commit sends it again. */
export const packingListSampleCommandId = '0199b2a0-7c31-7abc-8def-120000000001';

/** The command id once the receipt that carried the document is voided. */
export const packingListReplacementCommandId = '0199b2a0-7c31-7abc-8def-120000000003';

const emptyMapping: PackingListMapping = { fields: {}, attributes: {} };

/** Suggested headers when the memory API answers a missing-column preview. */
export const packingListSampleSuggestedMapping: PackingListMapping = {
  fields: {
    purchaseOrderNumber: 'Purchase order',
    itemCode: 'Item code',
    packageNumber: 'Package number',
    packageType: 'Package type',
    quantity: 'Qty',
    unit: 'Unit',
  },
  attributes: {},
};

function readyRow(rowNumber: number, packageNumber: string, value: string): PackingListRow {
  return {
    rowNumber,
    packageNumber,
    purchaseOrderNumber: 'PO-0001',
    purchaseOrderLineNumber: 1,
    itemCode: 'ITEM-001',
    purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
    quantity: { value, unit: 'PCS' },
    unitDecimals: 3,
    outcome: 'ready',
    issues: [],
  };
}

const decimalsRefused: PackingListRow = {
  rowNumber: 2,
  packageNumber: 'P-02',
  purchaseOrderNumber: 'PO-0001',
  purchaseOrderLineNumber: 1,
  itemCode: 'ITEM-001',
  purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
  quantity: { value: '12.5', unit: 'H87' },
  unitDecimals: 0,
  outcome: 'refused',
  issues: [
    {
      code: purchasingCommandErrors.tooManyDecimals.code,
      field: 'quantity',
      message: `${purchasingCommandErrors.tooManyDecimals.message} (12.5, at most 0 decimals)`,
      value: '12.5',
    },
  ],
};

const unitRefused: PackingListRow = {
  rowNumber: 3,
  packageNumber: 'P-03',
  purchaseOrderNumber: 'PO-0001',
  purchaseOrderLineNumber: 1,
  itemCode: 'ITEM-001',
  purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
  quantity: { value: '10.000', unit: 'KGM' },
  unitDecimals: 3,
  outcome: 'refused',
  issues: [
    {
      code: purchasingCommandErrors.unitNotAllowed.code,
      field: 'unit',
      message: `${purchasingCommandErrors.unitNotAllowed.message} (KGM on the row, H87 on the line)`,
      value: 'KGM',
    },
  ],
};

const lineNotOpen: PackingListRow = {
  rowNumber: 4,
  packageNumber: 'P-04',
  purchaseOrderNumber: 'PO-0001',
  purchaseOrderLineNumber: null,
  itemCode: 'ITEM-999',
  purchaseOrderLineId: null,
  quantity: { value: '10.000', unit: 'PCS' },
  unitDecimals: 3,
  outcome: 'refused',
  issues: [
    {
      code: packingListErrors.lineNotOpen.code,
      field: 'itemCode',
      message: packingListErrors.lineNotOpen.message,
      value: 'ITEM-999',
    },
  ],
};

const firstRow = readyRow(1, 'P-01', '40.000');
const cleanRows = [firstRow, readyRow(2, 'P-02', '60.000')];

function previewOf(rows: PackingListRow[]): PackingListPreview {
  const ready = rows.filter((row) => row.outcome === 'ready');
  return {
    supplierDocumentNumber: 'PL-100',
    supplierDocumentDate: '2026-12-01',
    commandId: packingListSampleCommandId,
    liveReceipt: null,
    headers: ['Package number', 'Quantity'],
    mapping: emptyMapping,
    suggestedMapping: null,
    rows,
    missingValues: [],
    unusedHeadings: [],
    readyCount: ready.length,
    refusedCount: rows.length - ready.length,
    lines:
      ready.length === 0
        ? []
        : [
            {
              purchaseOrderLineId: receivingSampleIds.purchaseOrderLine,
              purchaseOrderNumber: 'PO-0001',
              lineNumber: 1,
              quantity: { value: '100.000', unit: 'PCS' },
              packageCount: ready.length,
              openQuantity: { value: '100.000', unit: 'PCS' },
              alreadyDeclared: { value: '0.000', unit: 'PCS' },
            },
          ],
  };
}

function mappingIncompletePreview(): PackingListPreview {
  const issue = {
    code: packingListErrors.mappingIncomplete.code,
    field: 'quantity',
    message: packingListErrors.mappingIncomplete.message,
    value: null,
  };
  const rows: PackingListRow[] = [
    {
      rowNumber: 1,
      packageNumber: null,
      purchaseOrderNumber: null,
      purchaseOrderLineNumber: null,
      itemCode: null,
      purchaseOrderLineId: null,
      quantity: null,
      unitDecimals: null,
      outcome: 'refused',
      issues: [issue],
    },
  ];
  return {
    supplierDocumentNumber: 'PL-100',
    supplierDocumentDate: '2026-12-01',
    commandId: null,
    liveReceipt: null,
    headers: ['Purchase order', 'Item code', 'Package number', 'Package type', 'Qty', 'Unit'],
    mapping: emptyMapping,
    suggestedMapping: packingListSampleSuggestedMapping,
    rows,
    missingValues: [],
    unusedHeadings: [],
    readyCount: 0,
    refusedCount: rows.length,
    lines: [],
  };
}

function mappingLooksComplete(mapping: PackingListMapping): boolean {
  const suggested = packingListSampleSuggestedMapping.fields;
  return (
    mapping.fields.quantity === suggested.quantity &&
    mapping.fields.purchaseOrderNumber === suggested.purchaseOrderNumber
  );
}

/** Fixed example previews. The server's tests prove the parsing, so nothing is worked out here. */
export function packingListSamplePreview(
  fileName: string,
  mapping: PackingListMapping = emptyMapping,
): PackingListPreview | null {
  switch (fileName) {
    case packingListSampleFiles.clean:
      return previewOf(cleanRows);
    case packingListSampleFiles.bad:
      return previewOf([firstRow, decimalsRefused, unitRefused, lineNotOpen]);
    case packingListSampleFiles.noWeights:
      return {
        ...previewOf(cleanRows),
        supplierDocumentDate: null,
        missingValues: [
          { field: 'netWeight', rowNumbers: [1, 2] },
          { field: 'grossWeight', rowNumbers: [2] },
        ],
      };
    case packingListSampleFiles.unusedHeadings:
      return { ...previewOf(cleanRows), unusedHeadings: ['Net wieght'] };
    case packingListSampleFiles.liveReceipt:
      return {
        ...previewOf(cleanRows),
        liveReceipt: {
          id: receivingSampleIds.expectedReceipt,
          number: 'ER-0001',
          status: 'submitted',
        },
      };
    case packingListSampleFiles.mappingIncomplete:
      return mappingLooksComplete(mapping) ? previewOf(cleanRows) : mappingIncompletePreview();
    default:
      return null;
  }
}
