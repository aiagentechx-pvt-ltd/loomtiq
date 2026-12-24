import { parseCsv } from '@loomtiq/migration';
import type { OutboundRecord } from '@loomtiq/contracts';
import type { OutboundDocument } from '../application/adapter-port-draft';
import { csvLines } from '../domain/csv-lines';
import {
  documentOf,
  goodsReceipt,
  lineBase,
  locationA,
  locationB,
  ORIGINAL_REFERENCE,
  recordHeader,
  REFERENCE,
  reversalOf,
} from './record-fixture';

const COMMON_COLUMNS =
  'reference,originalReference,originalDocumentNumber,originalYear,kind,movementId,commandId,branchCode,businessDate,occurredAt,reversalOf,lineNumber,itemCode,variantCode,quantity,unit,baseQuantity,baseUnit,lotCode,ownerKind,ownerPartyCode';

const rowsOf = (document: OutboundDocument) => {
  const table = parseCsv(csvLines(document));
  return table.rows.map((row) =>
    Object.fromEntries(table.headers.map((heading, column) => [heading, row.cells[column]])),
  );
};

describe('CSV lines', () => {
  it('#500 TC2 writes one row per line, with quantities as they are', () => {
    expect(csvLines(documentOf())).toContain('"LOT ""7"", part 1"');
    expect(rowsOf(documentOf())).toMatchObject([
      {
        reference: REFERENCE,
        originalReference: '',
        branchCode: 'BR-A',
        businessDate: '2026-12-24',
        goodsReceiptNumber: 'GR-00001',
        supplierCode: 'SUP-A',
        lineNumber: '1',
        itemCode: 'item_a',
        quantity: '1500.000',
        unit: 'KGM',
        baseQuantity: '1500000',
        baseUnit: 'GRM',
        lotCode: 'LOT "7", part 1',
        toLocationCode: 'LOC-A',
        purchaseOrderNumber: 'PO-1',
      },
      { lineNumber: '2', lotCode: '', purchaseOrderNumber: '', purchaseOrderLineId: '' },
    ]);
  });

  it('#500 TC2 a reversal names the document it reverses on every row', () => {
    const original = {
      originalReference: ORIGINAL_REFERENCE,
      originalDocumentNumber: '4711',
      originalYear: '2026',
    };
    expect(rowsOf(reversalOf(goodsReceipt))).toMatchObject([original, original]);
  });

  it.each<{ record: OutboundRecord; columns: string; cells: string[] }>([
    {
      record: { ...goodsReceipt },
      columns:
        'goodsReceiptNumber,supplierCode,purchaseOrderNumber,purchaseOrderLineId,toLocationCode,status',
      cells: [
        'GR-00001',
        'SUP-A',
        'PO-1',
        '018f0000-0000-7000-8000-000000000109',
        'LOC-A',
        'available',
      ],
    },
    {
      record: {
        kind: 'production_issue',
        ...recordHeader,
        sourceDocument: { type: 'job', id: null, code: 'JOB-1' },
        lines: [
          { ...lineBase, fromLocation: locationA, toLocation: locationB, status: 'available' },
        ],
      },
      columns: 'sourceDocumentType,sourceDocumentCode,fromLocationCode,toLocationCode,status',
      cells: ['job', 'JOB-1', 'LOC-A', 'LOC-B', 'available'],
    },
    {
      record: {
        kind: 'transfer',
        ...recordHeader,
        lines: [
          { ...lineBase, fromLocation: locationA, toLocation: locationB, status: 'available' },
        ],
      },
      columns: 'fromLocationCode,toLocationCode,status',
      cells: ['LOC-A', 'LOC-B', 'available'],
    },
    {
      record: {
        kind: 'adjustment',
        ...recordHeader,
        reasonCode: 'count',
        lines: [{ ...lineBase, location: locationA, status: 'available', direction: 'loss' }],
      },
      columns: 'reasonCode,locationCode,status,direction',
      cells: ['count', 'LOC-A', 'available', 'loss'],
    },
    {
      record: {
        kind: 'status_change',
        ...recordHeader,
        reasonCode: 'release',
        lines: [
          { ...lineBase, location: locationA, fromStatus: 'quality_hold', toStatus: 'available' },
        ],
      },
      columns: 'reasonCode,locationCode,fromStatus,toStatus',
      cells: ['release', 'LOC-A', 'quality_hold', 'available'],
    },
  ])('#500 TC2 keeps the columns of $record.kind in their order', ({ record, columns, cells }) => {
    const table = parseCsv(csvLines(documentOf(record)));

    expect(table.headers.join(',')).toBe(`${COMMON_COLUMNS},${columns}`);
    expect(table.rows[0]?.cells.slice(-cells.length)).toEqual(cells);
  });

  it('#500 TC2 refuses a code a spreadsheet would run, naming the column and the value', () => {
    const record = { ...goodsReceipt, branch: { ...recordHeader.branch, code: '=A1' } };

    expect(() => csvLines(documentOf(record))).toThrow(/branchCode "=A1"/);
  });
});
