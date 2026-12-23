import {
  ledgerPageSchema,
  ledgerQuerySchema,
  stockStatuses,
  type LedgerPage,
  type LedgerRow,
} from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { decodeLedgerCursor, encodeLedgerCursor } from '../domain/page-cursor';
import {
  pageLedgerLines,
  stockKeyIdsOfItem,
  type LedgerLineRow,
} from '../infra/ledger-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

const statusSchema = z.enum(stockStatuses);

function quantityOf(value: string, unit: string) {
  return { value: plainString(parseDecimal(value)), unit };
}

function sourceDocumentOf(row: LedgerLineRow) {
  if (row.sourceDocumentType === null) {
    return null;
  }
  return {
    type: row.sourceDocumentType,
    id: row.sourceDocumentId,
    code: row.sourceDocumentCode ?? '',
  };
}

/** A line's two keys always differ (`movement_line_keys_differ_chk`), so a key that is not the target is the source. */
function directionFor(stockKeyId: string, row: LedgerLineRow): LedgerRow['direction'] {
  return row.toStockKeyId === stockKeyId ? 'in' : 'out';
}

function toLedgerRow(
  row: LedgerLineRow,
  baseUnit: string,
  stockKeyId: string | undefined,
): LedgerRow {
  return {
    movementId: row.movementId,
    lineId: row.lineId,
    movementType: row.movementType,
    postedAt: row.postedAt.toISOString(),
    businessDate: row.businessDate,
    from: {
      locationId: row.fromLocationId,
      code: row.fromLocationCode,
      status: statusSchema.parse(row.fromStatus),
    },
    to: {
      locationId: row.toLocationId,
      code: row.toLocationCode,
      status: statusSchema.parse(row.toStatus),
    },
    quantity: quantityOf(row.quantityValue, row.quantityUnit),
    baseQuantity: quantityOf(row.baseQuantity, baseUnit),
    ...(stockKeyId !== undefined && { direction: directionFor(stockKeyId, row) }),
    reasonCode: row.reasonCode,
    sourceDocument: sourceDocumentOf(row),
    postedBy: { id: row.postedById, name: row.postedByName },
    reversalOf: row.reversalOf,
  };
}

/** Ledger rows for one stock key or one item, newest first. */
export async function readLedger(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  query: unknown,
): Promise<LedgerPage> {
  const parsed = parseQuery(ledgerQuerySchema, query);
  const after = decodeLedgerCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const itemKeyIds =
      parsed.itemId === undefined ? undefined : await stockKeyIdsOfItem(tx, parsed.itemId);
    const found = await pageLedgerLines(tx, {
      stockKeyId: parsed.stockKeyId,
      itemKeyIds,
      from: parsed.from,
      to: parsed.to,
      movementType: parsed.movementType,
      after,
      limit: parsed.pageSize + 1,
    });
    const page = found.slice(0, parsed.pageSize);
    const unitIds = [...new Set(page.map((row) => row.baseUnitId))];
    const codes = await ports.unitCodes(tx, unitIds);
    const rows = page.map((row) => {
      const unit = codes.get(row.baseUnitId);
      if (unit === undefined) {
        throw new Error(`Base unit ${row.baseUnitId} has no unit code.`);
      }
      return toLedgerRow(row, unit, parsed.stockKeyId);
    });
    const last = page[page.length - 1];
    return ledgerPageSchema.parse({
      rows,
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeLedgerCursor({ postedAt: last.postedAt.toISOString(), lineId: last.lineId })
          : null,
    });
  });
}
