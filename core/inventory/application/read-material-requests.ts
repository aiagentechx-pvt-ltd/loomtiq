import {
  materialRequestListQuerySchema,
  materialRequestPageSchema,
  materialRequestSchema,
  materialRequestStates,
  requestReservationsSchema,
  type MaterialRequest,
  type MaterialRequestPage,
  type RequestReservations,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { ExactDecimal, parseDecimal, plainString } from '@loomtiq/decimal';
import { z } from 'zod';
import { decodeIdCursor, encodeIdCursor } from '../domain/page-cursor';
import {
  countRequestLines,
  findMaterialRequestHeader,
  loadRequestLines,
  loadRequestReservations,
  pageMaterialRequests,
  totalReservationsByLine,
  type MaterialRequestHeaderRow,
  type ReservationDetailRow,
} from '../infra/material-request-queries';
import { quantityIn, unitCodesOf } from './read-quantities';
import {
  parseQuery,
  readInScope,
  type InventoryReadPorts,
  type InventoryReader,
} from './read-deps';

const requestStateSchema = z.enum(materialRequestStates);

function forDocumentOf(row: MaterialRequestHeaderRow) {
  if (row.forDocumentType === null || row.forDocumentCode === null) {
    return null;
  }
  return { type: row.forDocumentType, code: row.forDocumentCode };
}

function headerFields(row: MaterialRequestHeaderRow) {
  return {
    materialRequestId: row.id,
    number: row.number,
    state: requestStateSchema.parse(row.state),
    forDocument: forDocumentOf(row),
    neededBy: row.neededBy,
    toLocation: { id: row.toLocationId, code: row.toLocationCode },
    raisedAt: row.raisedAt.toISOString(),
    raisedBy: { id: row.raisedById, name: row.raisedByName },
  };
}

/** Requests of the caller's scope, newest first, optionally of one state. */
export async function readMaterialRequests(
  reader: InventoryReader,
  query: unknown,
): Promise<MaterialRequestPage> {
  const parsed = parseQuery(materialRequestListQuerySchema, query);
  const afterId = decodeIdCursor(parsed.pageToken);
  return readInScope(reader, async (tx) => {
    const found = await pageMaterialRequests(tx, {
      state: parsed.state,
      afterId,
      limit: parsed.pageSize + 1,
    });
    const page = found.slice(0, parsed.pageSize);
    const lineCounts = await countRequestLines(
      tx,
      page.map((row) => row.id),
    );
    const last = page[page.length - 1];
    return materialRequestPageSchema.parse({
      rows: page.map((row) => ({ ...headerFields(row), lineCount: lineCounts.get(row.id) ?? 0 })),
      nextPageToken:
        found.length > parsed.pageSize && last !== undefined ? encodeIdCursor(last.id) : null,
    });
  });
}

/**
 * One request with each line's requested, allocated (still held), issued and open quantity, all in
 * the item's base unit, as the caller's transaction sees it: for a module that must check what was
 * issued before it writes. Null when the request is not in scope.
 */
export async function readMaterialRequestInTransaction(
  tx: AppDatabase,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  materialRequestId: string,
): Promise<MaterialRequest | null> {
  const header = await findMaterialRequestHeader(tx, materialRequestId);
  if (header === null) {
    return null;
  }
  const lines = await loadRequestLines(tx, [header.id]);
  const totals = await totalReservationsByLine(
    tx,
    lines.map((line) => line.lineId),
  );
  const codes = await unitCodesOf(tx, ports, lines);
  return materialRequestSchema.parse({
    ...headerFields(header),
    lineCount: lines.length,
    version: header.version,
    note: header.note,
    lines: lines.map((line) => {
      const issued = totals.get(line.lineId)?.consumed ?? '0';
      const open = ExactDecimal.max(
        parseDecimal(line.requestedBase).minus(parseDecimal(issued)),
        parseDecimal('0'),
      );
      return {
        lineId: line.lineId,
        lineNo: line.lineNo,
        item: { id: line.itemId, code: line.itemCode, name: line.itemName },
        variant:
          line.variantId === null
            ? null
            : { id: line.variantId, code: line.variantCode, label: line.variantLabel },
        requested: quantityIn(codes, line.baseUnitId, line.requestedBase),
        allocated: quantityIn(codes, line.baseUnitId, totals.get(line.lineId)?.held ?? '0'),
        issued: quantityIn(codes, line.baseUnitId, issued),
        open: quantityIn(codes, line.baseUnitId, plainString(open)),
      };
    }),
  });
}

/** One request with its line quantities, read in a transaction of its own. Null when it is not in the caller's scope. */
export async function readMaterialRequest(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  materialRequestId: string,
): Promise<MaterialRequest | null> {
  return readInScope(reader, (tx) =>
    readMaterialRequestInTransaction(tx, ports, materialRequestId),
  );
}

function heldOf(row: ReservationDetailRow) {
  return parseDecimal(row.reservedBase)
    .minus(parseDecimal(row.consumedBase))
    .minus(parseDecimal(row.releasedBase));
}

/** open while quantity is still held; otherwise consumed if anything was issued, else released. */
function reservationStateOf(row: ReservationDetailRow) {
  if (heldOf(row).gt(0)) {
    return 'open';
  }
  return parseDecimal(row.consumedBase).gt(0) ? 'consumed' : 'released';
}

/**
 * Every reservation of one request, open or not, with its place, policy and who reserved it, as the
 * caller's transaction sees it: for a module that must check what is still held before it writes.
 * `reserved` is what is still held. A request that is not in scope has no rows.
 */
export async function readRequestReservationsInTransaction(
  tx: AppDatabase,
  ports: Pick<InventoryReadPorts, 'unitCodes'>,
  materialRequestId: string,
): Promise<RequestReservations> {
  const found = await loadRequestReservations(tx, materialRequestId);
  const codes = await unitCodesOf(tx, ports, found);
  return requestReservationsSchema.parse({
    rows: found.map((row) => ({
      reservationId: row.reservationId,
      requestLineId: row.requestLineId,
      item: { id: row.itemId, code: row.itemCode, name: row.itemName },
      stockKeyId: row.stockKeyId,
      location: { id: row.locationId, code: row.locationCode },
      reserved: quantityIn(codes, row.baseUnitId, plainString(heldOf(row))),
      consumed: quantityIn(codes, row.baseUnitId, row.consumedBase),
      released: quantityIn(codes, row.baseUnitId, row.releasedBase),
      state: reservationStateOf(row),
      policy: { id: row.policyId, version: row.policyVersion },
      reservedAt: row.reservedAt.toISOString(),
      reservedBy: { id: row.reservedById, name: row.reservedByName },
    })),
  });
}

/** The stock held for one request, read in a transaction of its own. */
export async function readRequestReservations(
  reader: InventoryReader,
  ports: InventoryReadPorts,
  materialRequestId: string,
): Promise<RequestReservations> {
  return readInScope(reader, (tx) =>
    readRequestReservationsInTransaction(tx, ports, materialRequestId),
  );
}
