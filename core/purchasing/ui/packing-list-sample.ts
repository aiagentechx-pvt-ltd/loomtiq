import {
  packingListErrors,
  type PackingListPreview,
  type PackingListRow,
} from '@loomtiq/contracts';
import { receivingSampleIds } from './purchasing-receiving-sample';

/** The memory API picks its sample preview by the name of the file it is given. */
export const packingListSampleFiles = {
  clean: 'packing-list-clean.csv',
  bad: 'packing-list-bad.csv',
  liveReceipt: 'packing-list-live-receipt.csv',
} as const;

/** The command id a sample preview hands back; the commit sends it again. */
export const packingListSampleCommandId = '0199b2a0-7c31-7abc-8def-120000000001';

const emptyMapping = { fields: {}, attributes: {} };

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

const refusedRow: PackingListRow = {
  rowNumber: 3,
  packageNumber: 'P-03',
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
    commandId: packingListSampleCommandId,
    liveReceipt: null,
    headers: ['Package number', 'Quantity'],
    mapping: emptyMapping,
    suggestedMapping: null,
    rows,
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

/** Fixed example previews. The server's tests prove the parsing, so nothing is worked out here. */
export function packingListSamplePreview(fileName: string): PackingListPreview | null {
  switch (fileName) {
    case packingListSampleFiles.clean:
      return previewOf(cleanRows);
    case packingListSampleFiles.bad:
      return previewOf([firstRow, refusedRow]);
    case packingListSampleFiles.liveReceipt:
      return {
        ...previewOf(cleanRows),
        liveReceipt: {
          id: receivingSampleIds.expectedReceipt,
          number: 'ER-0001',
          status: 'submitted',
        },
      };
    default:
      return null;
  }
}
