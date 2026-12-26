import {
  movementQuerySchema,
  movementViewSchema,
  type MovementSummary,
  type MovementView,
} from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { decodeLineNumberCursor, encodeLineNumberCursor } from '../domain/page-cursor';
import {
  countMovementLines,
  findMovementHeader,
  pageMovementLines,
  type MovementHeaderRow,
} from '../infra/movement-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';
import { quantityIn, unitCodesOf } from './read-quantities';

export function sourceDocumentOf(
  header: Pick<MovementHeaderRow, 'sourceDocumentType' | 'sourceDocumentId' | 'sourceDocumentCode'>,
) {
  if (header.sourceDocumentType === null) {
    return null;
  }
  return {
    type: header.sourceDocumentType,
    id: header.sourceDocumentId,
    code: header.sourceDocumentCode ?? '',
  };
}

/** What a movement is, without its lines. */
export function movementSummaryOf(header: MovementHeaderRow, lineCount: number): MovementSummary {
  return {
    movementId: header.movementId,
    movementType: header.movementType,
    postedAt: header.postedAt.toISOString(),
    businessDate: header.businessDate,
    postedBy: { id: header.postedById, name: header.postedByName },
    reasonCode: header.reasonCode,
    sourceDocument: sourceDocumentOf(header),
    reversalOf: header.reversalOf,
    lineCount,
  };
}

/** One movement with one page of its lines, or null when it is not in the caller's scope. */
export async function readMovement(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  request: { readonly movementId: string; readonly query: unknown },
): Promise<MovementView | null> {
  const { movementId } = request;
  if (!z.uuid().safeParse(movementId).success) {
    return null;
  }
  const parsed = parseQuery(movementQuerySchema, request.query);
  const afterLineNumber = decodeLineNumberCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const header = await findMovementHeader(tx, movementId);
    if (header === null) {
      return null;
    }
    const lineCount = await countMovementLines(tx, movementId);
    const found = await pageMovementLines(tx, {
      movementId,
      afterLineNumber,
      limit: parsed.pageSize + 1,
    });
    const page = found.slice(0, parsed.pageSize);
    const codes = await unitCodesOf(tx, ports, page);
    const last = page[page.length - 1];
    return movementViewSchema.parse({
      ...movementSummaryOf(header, lineCount),
      note: header.note,
      lines: page.map((line) => ({
        lineId: line.lineId,
        lineNumber: line.lineNumber,
        item: { id: line.itemId, code: line.itemCode, name: line.itemName },
        variant: line.variant,
        from: line.from,
        to: line.to,
        quantity: { value: plainString(parseDecimal(line.quantityValue)), unit: line.quantityUnit },
        baseQuantity: quantityIn(codes, line.baseUnitId, line.baseQuantity),
      })),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeLineNumberCursor(last.lineNumber)
          : null,
    });
  });
}
