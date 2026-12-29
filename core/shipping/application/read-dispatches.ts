import {
  dispatchLimits,
  dispatchListQuerySchema,
  dispatchListSchema,
  dispatchLookupQuerySchema,
  dispatchLookupSchema,
  dispatchSheetSchema,
  readyDispatchesQuerySchema,
  readyDispatchesSchema,
  type DispatchList,
  type DispatchLookup,
  type DispatchSheet,
  type ReadyDispatches,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import {
  countDispatchLines,
  findDispatchById,
  findDispatchesByCode,
  findReadyDispatchesOfStock,
  loadDispatchLines,
  pageDispatches,
  type DispatchLineRow,
  type DispatchRow,
} from '../infra/dispatch-queries';
import { parseQuery, readInScope, type ShippingReader } from './read-deps';

function unitOf(
  id: string | null,
  code: string | null,
  typeKey: string | null,
): { id: string; code: string; typeKey: string } | null {
  return id === null || code === null || typeKey === null ? null : { id, code, typeKey };
}

function lineOf(line: DispatchLineRow) {
  return {
    lineNumber: line.lineNumber,
    stockKeyId: line.stockKeyId,
    item: { id: line.itemId, code: line.itemCode, name: line.itemName },
    variant:
      line.variantId === null || line.variantCode === null || line.variantLabel === null
        ? null
        : { id: line.variantId, code: line.variantCode, label: line.variantLabel },
    place: { id: line.placeId, code: line.placeCode },
    lotCode: line.lotCode,
    quantity: { value: line.quantityValue, unit: line.quantityUnit },
    handlingUnit: unitOf(line.unitId, line.unitCode, line.unitTypeKey),
    namedUnit:
      line.namedUnitId === null || line.namedUnitCode === null
        ? null
        : { id: line.namedUnitId, code: line.namedUnitCode },
  };
}

function shippedOf(row: DispatchRow) {
  if (row.shippedAt === null || row.shippedById === null || row.shippedByName === null) {
    return null;
  }
  return {
    at: row.shippedAt.toISOString(),
    by: { id: row.shippedById, name: row.shippedByName },
    movementIds: [row.shipMovementId, row.shipUnitsMovementId].filter((id) => id !== null),
  };
}

/** The sheets of the dispatches: one query for the lines and one port call each for the creators' and branches' names. */
async function sheetsOf(
  tx: AppDatabase,
  reader: ShippingReader,
  rows: readonly DispatchRow[],
): Promise<DispatchSheet[]> {
  if (rows.length === 0) {
    return [];
  }
  const lines = await loadDispatchLines(
    tx,
    rows.map((row) => row.id),
  );
  const names = await reader.personNames(
    tx,
    rows.map((row) => row.createdBy),
  );
  const branchNames = await reader.branchNames(
    tx,
    rows.map((row) => row.branchId),
  );
  return rows.map((row) => {
    const own = lines.filter((line) => line.dispatchId === row.id);
    const creatorName = names.get(row.createdBy);
    if (creatorName === undefined) {
      throw new Error(
        `Dispatch ${row.number} has a creator ${row.createdBy} with no name to show.`,
      );
    }
    const branchName = branchNames.get(row.branchId);
    if (branchName === undefined) {
      throw new Error(
        `Dispatch ${row.number} leaves from branch ${row.branchId}, which has no name to show.`,
      );
    }
    return dispatchSheetSchema.parse({
      dispatchId: row.id,
      number: row.number,
      status: row.status,
      version: row.version,
      branchName,
      businessDate: row.businessDate,
      customerName: row.customerName,
      customerReference: row.customerReference,
      destination: row.destination,
      vehicleRef: row.vehicleRef,
      driverName: row.driverName,
      sealRef: row.sealRef,
      deliveryNoteRef: row.deliveryNoteRef,
      passNumber: row.passNumber,
      passCode: row.passCode,
      createdBy: { id: row.createdBy, name: creatorName },
      createdAt: row.createdAt.toISOString(),
      shipped: shippedOf(row),
      lines: own.map(lineOf),
      unitCount: new Set(own.flatMap((line) => line.namedUnitId ?? [])).size,
    });
  });
}

/** Dispatches of the caller's scope, newest first, optionally of one status: at most `listMax`. */
export async function readDispatches(
  reader: ShippingReader,
  query: unknown,
): Promise<DispatchList> {
  const { status } = parseQuery(dispatchListQuerySchema, query);
  return readInScope(reader, async (tx) => {
    const page = await pageDispatches(tx, { status, limit: dispatchLimits.listMax });
    const totals = await countDispatchLines(
      tx,
      page.map((row) => row.id),
    );
    return dispatchListSchema.parse({
      rows: page.map((row) => ({
        dispatchId: row.id,
        number: row.number,
        status: row.status,
        version: row.version,
        businessDate: row.businessDate,
        customerName: row.customerName,
        customerReference: row.customerReference,
        vehicleRef: row.vehicleRef,
        lineCount: totals.get(row.id)?.lineCount ?? 0,
        unitCount: totals.get(row.id)?.unitCount ?? 0,
        shippedAt: row.shippedAt?.toISOString() ?? null,
      })),
    });
  });
}

/** One dispatch with its lines, for printing. Null when it is not in the caller's scope. */
export async function readDispatch(
  reader: ShippingReader,
  dispatchId: string,
): Promise<DispatchSheet | null> {
  return readInScope(reader, async (tx) => {
    const found = await findDispatchById(tx, dispatchId);
    if (found === null) {
      return null;
    }
    const [sheet] = await sheetsOf(tx, reader, [found]);
    return sheet ?? null;
  });
}

/** The dispatch for a scanned pass code, a typed pass number or a dispatch number, in that order. */
export async function lookupDispatch(
  reader: ShippingReader,
  query: unknown,
): Promise<DispatchLookup> {
  const { code } = parseQuery(dispatchLookupQuerySchema, query);
  const passCode = code.toLowerCase();
  return readInScope(reader, async (tx) => {
    const found = await findDispatchesByCode(tx, { passCode, code });
    const match =
      found.find((row) => row.passCode === passCode) ??
      found.find((row) => row.passNumber === code) ??
      found.find((row) => row.number === code);
    return dispatchLookupSchema.parse({
      dispatch: match === undefined ? null : (await sheetsOf(tx, reader, [match]))[0],
    });
  });
}

/**
 * The ready dispatches in the caller's scope with a line of this stock key, newest first, at most
 * `listMax`. A caller warns with it before that stock moves; for a whole unit it asks for each key inside.
 */
export async function readReadyDispatchesOfStock(
  reader: ShippingReader,
  query: unknown,
): Promise<ReadyDispatches> {
  const { stockKeyId } = parseQuery(readyDispatchesQuerySchema, query);
  return readInScope(reader, async (tx) =>
    readyDispatchesSchema.parse({
      dispatches: await findReadyDispatchesOfStock(tx, {
        stockKeyId,
        limit: dispatchLimits.listMax,
      }),
    }),
  );
}
