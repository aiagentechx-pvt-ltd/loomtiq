import { and, asc, eq, inArray, sql, sum } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { dispatch, dispatchLine } from './schema';

export interface NewDispatch {
  branchId: string;
  number: string;
  businessDate: string;
  customerName: string;
  customerReference: string;
  destination: string | null;
  vehicleRef: string;
  driverName: string;
  sealRef: string | null;
  deliveryNoteRef: string | null;
  passNumber: string;
  passCode: string;
  stamp: WriteStamp;
}

/** A line as it was when the dispatch was made. The unit columns are null for loose stock. */
export interface NewDispatchLine {
  lineNumber: number;
  stockKeyId: string;
  itemId: string;
  itemCode: string;
  itemName: string;
  placeId: string;
  placeCode: string;
  lotCode: string | null;
  variant: { id: string; code: string; label: string } | null;
  quantity: { value: string; unit: string };
  holdingUnit: { id: string; code: string; typeKey: string } | null;
  namedUnit: { id: string; code: string } | null;
}

/** What ready dispatches already take: quantity per stock key, and the units already named. */
export interface OpenDispatchTargets {
  readonly openByStockKey: ReadonlyMap<string, string>;
  readonly namedUnitIds: ReadonlySet<string>;
}

export const DISPATCH_NUMBER_INDEX = 'dispatch_tenant_number_uidx';
export const DISPATCH_PASS_NUMBER_INDEX = 'dispatch_tenant_pass_number_uidx';

/** Writes one `ready` dispatch and returns its id. */
export async function insertDispatch(tx: AppDatabase, row: NewDispatch): Promise<string> {
  const { stamp, ...columns } = row;
  const id = uuidv7();
  await tx
    .insert(dispatch)
    .values({ ...stampInsert({ ...stamp, version: 1 }), ...columns, id, status: 'ready' });
  return id;
}

/** Writes the lines of one dispatch in one statement. */
export async function insertDispatchLines(
  tx: AppDatabase,
  dispatchLines: {
    dispatchId: string;
    branchId: string;
    stamp: WriteStamp;
    lines: readonly NewDispatchLine[];
  },
): Promise<void> {
  const { dispatchId, branchId, stamp, lines } = dispatchLines;
  await tx.insert(dispatchLine).values(
    lines.map((line) => ({
      ...stampInsert({ ...stamp, version: 1 }),
      id: uuidv7(),
      branchId,
      dispatchId,
      lineNumber: line.lineNumber,
      stockKeyId: line.stockKeyId,
      itemId: line.itemId,
      itemCode: line.itemCode,
      itemName: line.itemName,
      placeId: line.placeId,
      placeCode: line.placeCode,
      lotCode: line.lotCode,
      variantId: line.variant?.id ?? null,
      variantCode: line.variant?.code ?? null,
      variantLabel: line.variant?.label ?? null,
      quantityValue: line.quantity.value,
      quantityUnit: line.quantity.unit,
      unitId: line.holdingUnit?.id ?? null,
      unitCode: line.holdingUnit?.code ?? null,
      unitTypeKey: line.holdingUnit?.typeKey ?? null,
      namedUnitId: line.namedUnit?.id ?? null,
      namedUnitCode: line.namedUnit?.code ?? null,
    })),
  );
}

/** Two grouped queries over the lines of `ready` dispatches, however many keys and units are asked. */
export async function findOpenDispatchTargets(
  tx: AppDatabase,
  ask: { stockKeyIds: readonly string[]; unitIds: readonly string[] },
): Promise<OpenDispatchTargets> {
  const openByStockKey = new Map<string, string>();
  const namedUnitIds = new Set<string>();
  if (ask.stockKeyIds.length > 0) {
    const rows = await tx
      .select({ stockKeyId: dispatchLine.stockKeyId, open: sum(dispatchLine.quantityValue) })
      .from(dispatchLine)
      .innerJoin(dispatch, eq(dispatch.id, dispatchLine.dispatchId))
      .where(
        and(eq(dispatch.status, 'ready'), inArray(dispatchLine.stockKeyId, [...ask.stockKeyIds])),
      )
      .groupBy(dispatchLine.stockKeyId);
    for (const row of rows) {
      openByStockKey.set(row.stockKeyId, row.open ?? '0');
    }
  }
  if (ask.unitIds.length > 0) {
    const rows = await tx
      .select({ namedUnitId: dispatchLine.namedUnitId })
      .from(dispatchLine)
      .innerJoin(dispatch, eq(dispatch.id, dispatchLine.dispatchId))
      .where(and(eq(dispatch.status, 'ready'), inArray(dispatchLine.namedUnitId, [...ask.unitIds])))
      .groupBy(dispatchLine.namedUnitId);
    for (const row of rows) {
      if (row.namedUnitId) {
        namedUnitIds.add(row.namedUnitId);
      }
    }
  }
  return { openByStockKey, namedUnitIds };
}

/** Holds the dispatch row until the transaction ends, so only one command can change its status. */
export async function lockDispatch(
  tx: AppDatabase,
  target: { dispatchId: string; branchId: string },
) {
  const [locked] = await tx
    .select({
      id: dispatch.id,
      number: dispatch.number,
      status: dispatch.status,
      version: dispatch.version,
      updatedBy: dispatch.updatedBy,
      updatedAt: dispatch.updatedAt,
    })
    .from(dispatch)
    .where(and(eq(dispatch.id, target.dispatchId), eq(dispatch.branchId, target.branchId)))
    .for('update');
  return locked;
}

/** The lines of one dispatch in line order. The named unit is null for loose stock. */
export function findDispatchLines(tx: AppDatabase, dispatchId: string) {
  return tx
    .select({
      stockKeyId: dispatchLine.stockKeyId,
      quantityValue: dispatchLine.quantityValue,
      quantityUnit: dispatchLine.quantityUnit,
      namedUnitId: dispatchLine.namedUnitId,
      namedUnitCode: dispatchLine.namedUnitCode,
    })
    .from(dispatchLine)
    .where(eq(dispatchLine.dispatchId, dispatchId))
    .orderBy(asc(dispatchLine.lineNumber));
}

export type StoredDispatchLine = Awaited<ReturnType<typeof findDispatchLines>>[number];

/** Marks a `ready` dispatch `shipped`. False when it was not ready, and then nothing changed. */
export async function markDispatchShipped(
  tx: AppDatabase,
  shipment: {
    dispatchId: string;
    shippedBy: { id: string; name: string };
    shipMovementId: string | null;
    shipUnitsMovementId: string | null;
    stamp: WriteStamp;
  },
): Promise<boolean> {
  const { dispatchId, shippedBy, shipMovementId, shipUnitsMovementId, stamp } = shipment;
  const shipped = await tx
    .update(dispatch)
    .set({
      ...stampUpdate(stamp),
      version: sql`${dispatch.version} + 1`,
      status: 'shipped',
      shippedAt: stamp.at,
      shippedById: shippedBy.id,
      shippedByName: shippedBy.name,
      shipMovementId,
      shipUnitsMovementId,
    })
    .where(and(eq(dispatch.id, dispatchId), eq(dispatch.status, 'ready')))
    .returning({ id: dispatch.id });
  return shipped.length > 0;
}

/** Marks a `ready` dispatch of the version the clerk read `cancelled`. False when it was not, and then nothing changed. */
export async function markDispatchCancelled(
  tx: AppDatabase,
  cancellation: { dispatchId: string; expectedVersion: number; stamp: WriteStamp },
): Promise<boolean> {
  const { dispatchId, expectedVersion, stamp } = cancellation;
  const cancelled = await tx
    .update(dispatch)
    .set({ ...stampUpdate(stamp), version: sql`${dispatch.version} + 1`, status: 'cancelled' })
    .where(
      and(
        eq(dispatch.id, dispatchId),
        eq(dispatch.status, 'ready'),
        eq(dispatch.version, expectedVersion),
      ),
    )
    .returning({ id: dispatch.id });
  return cancelled.length > 0;
}
