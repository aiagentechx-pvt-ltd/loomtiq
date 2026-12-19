import { movementListQuerySchema, movementPageSchema, type MovementPage } from '@loomtiq/contracts';
import { decodeMovementCursor, encodeMovementCursor } from '../domain/page-cursor';
import { lineCountsByMovement, pageMovements } from '../infra/movement-queries';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';
import { sourceDocumentOf } from './read-movement';

/** Posted movements in the caller's scope, newest first, each with its line count. */
export async function readMovements(
  reader: InventoryReader,
  query: unknown,
): Promise<MovementPage> {
  const parsed = parseQuery(movementListQuerySchema, query);
  const after = decodeMovementCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const found = await pageMovements(tx, { after, limit: parsed.pageSize + 1 });
    const page = found.slice(0, parsed.pageSize);
    const lineCounts = await lineCountsByMovement(
      tx,
      page.map((header) => header.movementId),
    );
    const last = page[page.length - 1];
    return movementPageSchema.parse({
      rows: page.map((header) => ({
        movementId: header.movementId,
        movementType: header.movementType,
        postedAt: header.postedAt.toISOString(),
        businessDate: header.businessDate,
        postedBy: { id: header.postedById, name: header.postedByName },
        reasonCode: header.reasonCode,
        sourceDocument: sourceDocumentOf(header),
        reversalOf: header.reversalOf,
        lineCount: lineCounts.get(header.movementId) ?? 0,
      })),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeMovementCursor({
              postedAt: last.postedAt.toISOString(),
              movementId: last.movementId,
            })
          : null,
    });
  });
}
