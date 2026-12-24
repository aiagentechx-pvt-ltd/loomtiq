import type { OutboundRecord } from '@loomtiq/contracts';
import { isFormulaLike, toCsv } from '@loomtiq/migration';
import type { OutboundDocument } from '../application/adapter-port-draft';

/** A heading and its text. An empty cell is null. */
type Cells = Record<string, string | null>;
type RecordLine = OutboundRecord['lines'][number];

/** A code that a spreadsheet would run as a formula. Quoting it would send the other system a different code. */
export class CsvValueRefusedError extends Error {
  constructor(column: string, value: string) {
    super(
      `${column} "${value}" cannot go into a CSV file, because a spreadsheet would run it as a formula. ` +
        'Send this connection as json, or change the code.',
    );
    this.name = 'CsvValueRefusedError';
  }
}

function headerCells({ reference, original, record }: OutboundDocument): Cells {
  return {
    reference,
    originalReference: original?.reference ?? null,
    originalDocumentNumber: original?.externalReference.documentNumber ?? null,
    originalYear: original?.externalReference.year ?? null,
    kind: record.kind,
    movementId: record.movementId,
    commandId: record.commandId,
    branchCode: record.branch.code,
    businessDate: record.businessDate,
    occurredAt: record.occurredAt,
    reversalOf: record.reversalOf,
  };
}

function lineCells(line: RecordLine): Cells {
  return {
    lineNumber: String(line.lineNumber),
    itemCode: line.item.code,
    variantCode: line.variant?.code ?? null,
    quantity: line.quantity.value,
    unit: line.quantity.unit,
    baseQuantity: line.baseQuantity.value,
    baseUnit: line.baseQuantity.unit,
    lotCode: line.lotCode,
    ownerKind: line.owner.kind,
    ownerPartyCode: line.owner.party?.code ?? null,
  };
}

/** The columns only this kind of document has, one entry per line. */
function flowCells(record: OutboundRecord): Cells[] {
  switch (record.kind) {
    case 'goods_receipt':
      return record.lines.map((line) => ({
        goodsReceiptNumber: record.goodsReceipt?.number ?? null,
        supplierCode: record.supplier?.code ?? null,
        purchaseOrderNumber: line.purchaseOrder?.number ?? null,
        purchaseOrderLineId: line.purchaseOrder?.lineId ?? null,
        toLocationCode: line.toLocation.code,
        status: line.status,
      }));
    case 'production_issue':
      return record.lines.map((line) => ({
        sourceDocumentType: record.sourceDocument?.type ?? null,
        sourceDocumentCode: record.sourceDocument?.code ?? null,
        fromLocationCode: line.fromLocation.code,
        toLocationCode: line.toLocation.code,
        status: line.status,
      }));
    case 'transfer':
      return record.lines.map((line) => ({
        fromLocationCode: line.fromLocation.code,
        toLocationCode: line.toLocation.code,
        status: line.status,
      }));
    case 'adjustment':
      return record.lines.map((line) => ({
        reasonCode: record.reasonCode,
        locationCode: line.location.code,
        status: line.status,
        direction: line.direction,
      }));
    case 'status_change':
      return record.lines.map((line) => ({
        reasonCode: record.reasonCode,
        locationCode: line.location.code,
        fromStatus: line.fromStatus,
        toStatus: line.toStatus,
      }));
  }
}

function assertPlainText(cells: Cells): void {
  for (const [column, value] of Object.entries(cells)) {
    if (value !== null && isFormulaLike(value)) {
      throw new CsvValueRefusedError(column, value);
    }
  }
}

/**
 * A header row, then one row per line of the record. The key order of the cells above is the column
 * order of the file, and a receiver may read by position. So a new column goes at the end of each case
 * in `flowCells`: a key added to `headerCells` or `lineCells` moves every column after it.
 */
export function csvLines(document: OutboundDocument): string {
  const header = headerCells(document);
  const flow = flowCells(document.record);
  const rows = document.record.lines.map((line, index) => ({
    ...header,
    ...lineCells(line),
    ...flow[index],
  }));
  rows.forEach(assertPlainText);
  return toCsv(
    Object.keys(rows[0] ?? {}),
    rows.map((row) => Object.values(row)),
  );
}
