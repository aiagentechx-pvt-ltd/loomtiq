import {
  allocationHoldPageSchema,
  allocationHoldQuerySchema,
  type AllocationHoldPage,
} from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { refusePageToken } from '../domain/page-cursor';
import { loadOpenHolds } from '../infra/allocation-board-queries';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

const holdCursorSchema = z.object({
  reservedAt: z.iso.datetime(),
  reservationId: z.uuid(),
});

function decodeHoldCursor(token: string | undefined) {
  if (token === undefined) {
    return undefined;
  }
  try {
    const parsed = holdCursorSchema.safeParse(
      JSON.parse(Buffer.from(token, 'base64url').toString()),
    );
    if (!parsed.success) {
      return refusePageToken();
    }
    return {
      reservedAt: new Date(parsed.data.reservedAt),
      reservationId: parsed.data.reservationId,
    };
  } catch {
    return refusePageToken();
  }
}

function encodeHoldCursor(reservedAt: Date, reservationId: string): string {
  return Buffer.from(
    JSON.stringify({ reservedAt: reservedAt.toISOString(), reservationId }),
  ).toString('base64url');
}

function quantityIn(codes: ReadonlyMap<string, string>, baseUnitId: string, value: string) {
  const unit = codes.get(baseUnitId);
  if (unit === undefined) {
    throw new Error(`Base unit ${baseUnitId} has no unit code.`);
  }
  return { value: plainString(parseDecimal(value)), unit };
}

/** Open holds, oldest first. How long a hold has stood is counted from `reservedAt`. */
export async function readAllocationHolds(
  reader: InventoryReader,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  request: { query: unknown; branchId: string },
): Promise<AllocationHoldPage> {
  const parsed = parseQuery(allocationHoldQuerySchema, request.query);
  const after = decodeHoldCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const found = await loadOpenHolds(tx, {
      branchId: request.branchId,
      itemId: parsed.itemId,
      after,
      limit: parsed.pageSize + 1,
    });
    const holds = found.slice(0, parsed.pageSize);
    const codes = await ports.unitCodes(tx, [...new Set(holds.map((hold) => hold.baseUnitId))]);
    const last = holds[holds.length - 1];
    return allocationHoldPageSchema.parse({
      rows: holds.map((hold) => ({
        reservationId: hold.reservationId,
        materialRequestId: hold.materialRequestId,
        number: hold.number,
        item: { id: hold.itemId, code: hold.itemCode, name: hold.itemName },
        lot:
          hold.lotId === null || hold.lotCode === null
            ? null
            : { id: hold.lotId, code: hold.lotCode },
        quantity: quantityIn(codes, hold.baseUnitId, hold.heldBase),
        reservedAt: hold.reservedAt.toISOString(),
        reservedBy: { id: hold.reservedById, name: hold.reservedByName },
      })),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined
          ? encodeHoldCursor(last.reservedAt, last.reservationId)
          : null,
    });
  });
}
