import { and, asc, eq, inArray, max, sql } from 'drizzle-orm';
import type { productionOrderEventReasons, productionOrderStatuses } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import {
  productionOrder,
  productionOrderLine,
  productionOrderOutput,
  productionOrderStatusEvent,
} from './order-schema';

export const ORDER_NUMBER_INDEX = 'production_order_number_uk';

export type OrderRow = typeof productionOrder.$inferSelect;
export type OrderLineRow = typeof productionOrderLine.$inferSelect;
export type OrderOutputRow = typeof productionOrderOutput.$inferSelect;

/** What a person says of an order. The rest is set by its steps. */
export type OrderContent = Pick<
  OrderRow,
  | 'itemId'
  | 'variantId'
  | 'quantityValue'
  | 'quantityUnit'
  | 'productionPlaceId'
  | 'neededBy'
  | 'recipeVersionId'
>;

/** An item the main output is packed in, with its count of pieces. */
export type PackedOutput = Pick<
  OrderOutputRow,
  'outputNumber' | 'itemId' | 'variantId' | 'expectedValue' | 'expectedUnit'
>;

/** What a release sets on a line. The rest is for later steps, or the repository's own. */
export type OrderLineCopy = Pick<
  OrderLineRow,
  | 'lineNumber'
  | 'packedOutputNumber'
  | 'itemId'
  | 'variantId'
  | 'stage'
  | 'exactValue'
  | 'exactUnit'
  | 'roundedValue'
  | 'baseUnit'
  | 'residueValue'
  | 'residueUnit'
  | 'underPercent'
  | 'overPercent'
  | 'linkAttributeKey'
  | 'linkRule'
>;

export type OrderOutputCopy = PackedOutput & Pick<OrderOutputRow, 'role' | 'packedRecipeVersionId'>;

interface DraftToWrite {
  readonly id: string;
  readonly branchId: string;
  readonly content: OrderContent;
  readonly packedOutputs: readonly PackedOutput[];
  readonly stamp: WriteStamp;
}

/** Held until commit. An order of another branch is not found, also when the caller works in both. */
export async function lockOrder(
  tx: AppDatabase,
  { orderId, branchId }: { orderId: string; branchId: string },
): Promise<OrderRow | null> {
  const [found] = await tx
    .select()
    .from(productionOrder)
    .where(and(eq(productionOrder.id, orderId), eq(productionOrder.branchId, branchId)))
    .for('update');
  return found ?? null;
}

/** The order that a request was raised for, held until commit. A request that another order has is no match. */
export async function lockOrderOfRequest(
  tx: AppDatabase,
  { orderId, materialRequestId }: { orderId: string; materialRequestId: string },
): Promise<OrderRow | null> {
  const [found] = await tx
    .select()
    .from(productionOrder)
    .where(
      and(
        eq(productionOrder.id, orderId),
        eq(productionOrder.materialRequestId, materialRequestId),
      ),
    )
    .for('update');
  return found ?? null;
}

/** The material request of an order, read without a lock. Null for a draft and for an unknown order. */
export async function requestIdOfOrder(
  tx: AppDatabase,
  { orderId, branchId }: { orderId: string; branchId: string },
): Promise<string | null> {
  const [found] = await tx
    .select({ materialRequestId: productionOrder.materialRequestId })
    .from(productionOrder)
    .where(and(eq(productionOrder.id, orderId), eq(productionOrder.branchId, branchId)));
  return found?.materialRequestId ?? null;
}

/** Why the order is in production: its first issue, dispensing or output. Null when nothing started it. */
export async function startReasonOf(tx: AppDatabase, orderId: string): Promise<string | null> {
  const [started] = await tx
    .select({ reason: productionOrderStatusEvent.reason })
    .from(productionOrderStatusEvent)
    .where(
      and(
        eq(productionOrderStatusEvent.orderId, orderId),
        eq(productionOrderStatusEvent.fromStatus, 'released'),
        eq(productionOrderStatusEvent.toStatus, 'in_progress'),
      ),
    );
  return started?.reason ?? null;
}

/** What the order is expected to bring in, in the order of its numbers. */
export function orderOutputsOf(tx: AppDatabase, orderId: string): Promise<OrderOutputRow[]> {
  return tx
    .select()
    .from(productionOrderOutput)
    .where(eq(productionOrderOutput.orderId, orderId))
    .orderBy(asc(productionOrderOutput.outputNumber));
}

/** Every line of the order, those beyond the recipe too, in the order of their numbers. */
export function orderLinesOf(tx: AppDatabase, orderId: string): Promise<OrderLineRow[]> {
  return tx
    .select()
    .from(productionOrderLine)
    .where(eq(productionOrderLine.orderId, orderId))
    .orderBy(asc(productionOrderLine.lineNumber));
}

/** The packed outputs of a draft, which has no others. */
export function packedOutputsOf(tx: AppDatabase, orderId: string): Promise<OrderOutputRow[]> {
  return tx
    .select()
    .from(productionOrderOutput)
    .where(
      and(eq(productionOrderOutput.orderId, orderId), eq(productionOrderOutput.role, 'packed')),
    )
    .orderBy(asc(productionOrderOutput.outputNumber));
}

interface PartsOwner {
  readonly id: string;
  readonly branchId: string;
  readonly stamp: WriteStamp;
}

const partOf = ({ id, branchId, stamp }: PartsOwner) => ({
  ...stampInsert({ ...stamp, version: 1 }),
  id: uuidv7(),
  branchId,
  orderId: id,
});

async function insertOutputs(
  tx: AppDatabase,
  owner: PartsOwner,
  outputs: readonly OrderOutputCopy[],
): Promise<OrderOutputRow[]> {
  if (outputs.length === 0) {
    return [];
  }
  const rows = outputs.map((output) => ({ ...output, ...partOf(owner) }));
  return tx.insert(productionOrderOutput).values(rows).returning();
}

const deleteOutputs = (tx: AppDatabase, orderId: string): Promise<OrderOutputRow[]> =>
  tx.delete(productionOrderOutput).where(eq(productionOrderOutput.orderId, orderId)).returning();

const insertPackedOutputs = (tx: AppDatabase, draft: DraftToWrite): Promise<OrderOutputRow[]> =>
  insertOutputs(
    tx,
    draft,
    draft.packedOutputs.map((packed) => ({
      ...packed,
      role: 'packed',
      packedRecipeVersionId: null,
    })),
  );

const isDraftAt = (id: string, version: number) =>
  and(
    eq(productionOrder.id, id),
    eq(productionOrder.status, 'draft'),
    eq(productionOrder.version, version),
  );

/** A new draft at version 1, without a number, and the first event of its history. */
export async function insertDraftOrder(
  tx: AppDatabase,
  draft: DraftToWrite & { readonly createdByName: string },
): Promise<OrderOutputRow[]> {
  const { id, branchId, content, createdByName, stamp } = draft;
  const inserted = stampInsert({ ...stamp, version: 1 });
  await tx
    .insert(productionOrder)
    .values({ ...inserted, ...content, id, branchId, status: 'draft' });
  await tx.insert(productionOrderStatusEvent).values({
    ...inserted,
    id: uuidv7(),
    branchId,
    orderId: id,
    toStatus: 'draft',
    reason: 'saved',
    createdByName,
  });
  return insertPackedOutputs(tx, draft);
}

/**
 * Replaces what a draft says, and gives back the packed outputs it had and has. `'refused'`, with
 * nothing changed, when the order is not a draft any more or was saved since it was read: a released
 * order never changes (ADR-0039 D4).
 */
export async function overwriteDraftOrder(
  tx: AppDatabase,
  draft: DraftToWrite & { readonly readVersion: number },
): Promise<{ dropped: OrderOutputRow[]; written: OrderOutputRow[] } | 'refused'> {
  const { id, readVersion, content, stamp } = draft;
  const changed = await tx
    .update(productionOrder)
    .set({ ...content, ...stampUpdate({ ...stamp, version: readVersion + 1 }) })
    .where(isDraftAt(id, readVersion))
    .returning({ id: productionOrder.id });
  if (changed.length === 0) {
    return 'refused';
  }
  const dropped = await deleteOutputs(tx, id);
  return { dropped, written: await insertPackedOutputs(tx, draft) };
}

interface Release {
  readonly number: string;
  readonly materialRequestId: string | null;
  readonly lines: readonly OrderLineCopy[];
  /** All of them: the packed ones of the draft too, with the version each was copied from. */
  readonly outputs: readonly OrderOutputCopy[];
  readonly createdByName: string;
  readonly stamp: WriteStamp;
}

/**
 * Gives a draft its number, lines, outputs and event. This is the only place that copies
 * a recipe, so the lines of the recipe never change what they ask for (ADR-0039 D3). The caller holds the order's lock.
 */
export async function releaseDraftOrder(
  tx: AppDatabase,
  order: Pick<OrderRow, 'id' | 'branchId' | 'version'>,
  release: Release,
): Promise<{ dropped: OrderOutputRow[]; outputs: OrderOutputRow[]; lines: OrderLineRow[] }> {
  const { id, branchId, version } = order;
  const { number, materialRequestId, createdByName, stamp } = release;
  const changed = await tx
    .update(productionOrder)
    .set({
      status: 'released',
      number,
      materialRequestId,
      ...stampUpdate({ ...stamp, version: version + 1 }),
    })
    .where(isDraftAt(id, version))
    .returning({ id: productionOrder.id });
  if (changed.length === 0) {
    throw new Error(`Order ${id} is not the draft at version ${version} that was locked.`);
  }
  const owner = { id, branchId, stamp };
  const dropped = await deleteOutputs(tx, id);
  // The lines name their packed output, so the outputs go in first.
  const outputs = await insertOutputs(tx, owner, release.outputs);
  const lines = await tx
    .insert(productionOrderLine)
    .values(release.lines.map((line) => ({ ...line, ...partOf(owner) })))
    .returning();
  await tx.insert(productionOrderStatusEvent).values({
    ...partOf(owner),
    fromStatus: 'draft',
    toStatus: 'released',
    reason: 'released',
    createdByName,
  });
  return { dropped, outputs, lines };
}

type NewStatusEvent = typeof productionOrderStatusEvent.$inferInsert;

/** Where an order goes, and what its event says about it. */
type OrderMove = Pick<NewStatusEvent, 'reasonCode' | 'movementId' | 'finalFigures'> & {
  readonly toStatus: (typeof productionOrderStatuses)[number];
  readonly reason: (typeof productionOrderEventReasons)[number];
  readonly createdByName: string;
  readonly stamp: WriteStamp;
};

/** Moves an order to its next status, with the event. The caller holds the order's lock and has judged the move. */
export async function moveOrder(
  tx: AppDatabase,
  order: Pick<OrderRow, 'id' | 'branchId' | 'version' | 'status'>,
  { stamp, ...event }: OrderMove,
): Promise<void> {
  const { id, branchId, version, status } = order;
  const changed = await tx
    .update(productionOrder)
    .set({ status: event.toStatus, ...stampUpdate({ ...stamp, version: version + 1 }) })
    .where(and(eq(productionOrder.id, id), eq(productionOrder.version, version)))
    .returning({ id: productionOrder.id });
  if (changed.length === 0) {
    throw new Error(`Order ${id} is not at the version ${version} that was locked.`);
  }
  await tx
    .insert(productionOrderStatusEvent)
    .values({ ...partOf({ id, branchId, stamp }), fromStatus: status, ...event });
}

/** Stores who finished a line, and when. The caller holds the order and has judged the total. */
export async function finishOrderLine(
  tx: AppDatabase,
  { id, version }: Pick<OrderLineRow, 'id' | 'version'>,
  { finishedByName, stamp }: { readonly finishedByName: string; readonly stamp: WriteStamp },
): Promise<void> {
  const finish = { finishedAt: stamp.at, finishedById: stamp.actorId, finishedByName };
  const changed = await tx
    .update(productionOrderLine)
    .set({ ...finish, ...stampUpdate({ ...stamp, version: version + 1 }) })
    .where(and(eq(productionOrderLine.id, id), eq(productionOrderLine.version, version)))
    .returning({ id: productionOrderLine.id });
  if (changed.length === 0) {
    throw new Error(`Order line ${id} is not at the version ${version} that was locked.`);
  }
}

/** Opens lines that were finished. The caller holds the order. */
export async function reopenOrderLines(
  tx: AppDatabase,
  orderLineIds: readonly string[],
  stamp: WriteStamp,
): Promise<void> {
  const changed = await tx
    .update(productionOrderLine)
    .set({
      finishedAt: null,
      finishedById: null,
      finishedByName: null,
      ...stampUpdate(stamp),
      version: sql`${productionOrderLine.version} + 1`,
    })
    .where(inArray(productionOrderLine.id, [...orderLineIds]))
    .returning({ id: productionOrderLine.id });
  if (changed.length !== orderLineIds.length) {
    throw new Error(`Not all of the order lines ${orderLineIds.join(', ')} could be opened.`);
  }
}

type NewExtraLine = Pick<
  OrderLineRow,
  | 'itemId'
  | 'variantId'
  | 'exactValue'
  | 'exactUnit'
  | 'roundedValue'
  | 'baseUnit'
  | 'underPercent'
  | 'overPercent'
  | 'extraReasonCode'
> & { readonly stamp: WriteStamp };

/** A line beyond the recipe, with the next number of its order. The caller holds the order, so no two lines get one number. */
export async function insertExtraLine(
  tx: AppDatabase,
  { id, branchId }: Pick<OrderRow, 'id' | 'branchId'>,
  { stamp, ...line }: NewExtraLine,
): Promise<OrderLineRow> {
  const [last] = await tx
    .select({ lineNumber: max(productionOrderLine.lineNumber) })
    .from(productionOrderLine)
    .where(eq(productionOrderLine.orderId, id));
  const lineNumber = (last?.lineNumber ?? 0) + 1;
  const row = { ...partOf({ id, branchId, stamp }), ...line, lineNumber, isExtra: true };
  const [inserted] = await tx.insert(productionOrderLine).values(row).returning();
  if (inserted === undefined) {
    throw new Error(`The extra line of order ${id} was not stored.`);
  }
  return inserted;
}
