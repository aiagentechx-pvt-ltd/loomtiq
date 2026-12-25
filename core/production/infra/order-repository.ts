import { and, eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { productionOrder, productionOrderOutput, productionOrderStatusEvent } from './order-schema';

export type OrderRow = typeof productionOrder.$inferSelect;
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

async function insertPackedOutputs(
  tx: AppDatabase,
  { id, branchId, packedOutputs, stamp }: DraftToWrite,
): Promise<OrderOutputRow[]> {
  if (packedOutputs.length === 0) {
    return [];
  }
  const rows = packedOutputs.map((packed) => ({
    ...packed,
    ...stampInsert({ ...stamp, version: 1 }),
    id: uuidv7(),
    branchId,
    orderId: id,
    role: 'packed',
  }));
  return tx.insert(productionOrderOutput).values(rows).returning();
}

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
    .where(
      and(
        eq(productionOrder.id, id),
        eq(productionOrder.status, 'draft'),
        eq(productionOrder.version, readVersion),
      ),
    )
    .returning({ id: productionOrder.id });
  if (changed.length === 0) {
    return 'refused';
  }
  const dropped = await tx
    .delete(productionOrderOutput)
    .where(eq(productionOrderOutput.orderId, id))
    .returning();
  return { dropped, written: await insertPackedOutputs(tx, draft) };
}
