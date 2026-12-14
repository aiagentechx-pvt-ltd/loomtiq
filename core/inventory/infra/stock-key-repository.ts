import { and, eq, inArray, isNull } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import { stockKeyIdentityText, type StockKeyDimensions } from '../domain/stock-key';
import { stockKey } from './schema';

export interface StockKeyRecord {
  id: string;
  branchId: string;
  itemId: string;
  variantId: string | null;
  locationId: string;
  lotId: string | null;
  serialId: string | null;
  handlingUnitId: string | null;
  segmentId: string | null;
  status: string;
  statusReason: string | null;
  ownerKind: string;
  ownerPartyId: string | null;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export async function findStockKey(tx: AppDatabase, id: string): Promise<StockKeyRecord | null> {
  const rows = await tx.select().from(stockKey).where(eq(stockKey.id, id)).limit(1);
  return rows[0] ? toRecord(rows[0]) : null;
}

/** Stock keys for the given ids; missing ids are absent from the map. */
export async function findStockKeys(
  tx: AppDatabase,
  ids: readonly string[],
): Promise<ReadonlyMap<string, StockKeyRecord>> {
  if (ids.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select()
    .from(stockKey)
    .where(inArray(stockKey.id, [...ids]));
  return new Map(rows.map((row) => [row.id, toRecord(row)]));
}

export async function internStockKey(
  tx: AppDatabase,
  stamp: WriteStamp,
  dimensions: StockKeyDimensions,
): Promise<{ id: string; created: boolean }> {
  const existing = await findByDimensions(tx, stamp.tenantId, dimensions);
  if (existing) {
    return { id: existing.id, created: false };
  }
  const id = uuidv7();
  const inserted = await tx
    .insert(stockKey)
    .values({
      id,
      ...stampInsert({ ...stamp, version: 1 }),
      branchId: dimensions.branchId,
      itemId: dimensions.itemId,
      variantId: dimensions.variantId,
      locationId: dimensions.locationId,
      lotId: dimensions.lotId,
      serialId: dimensions.serialId,
      handlingUnitId: dimensions.handlingUnitId,
      segmentId: dimensions.segmentId,
      status: dimensions.status,
      statusReason: dimensions.statusReason,
      ownerKind: dimensions.ownerKind,
      ownerPartyId: dimensions.ownerPartyId,
    })
    .onConflictDoNothing()
    .returning({ id: stockKey.id });
  if (inserted[0]) {
    return { id: inserted[0].id, created: true };
  }
  const again = await findByDimensions(tx, stamp.tenantId, dimensions);
  if (!again) {
    throw new Error('The stock key was not visible after the insert race.');
  }
  return { id: again.id, created: false };
}

function compareIdentityText(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

/**
 * Creates every needed stock key once, in identity-text order, so two postings
 * that name the same new keys cannot deadlock on insert.
 */
export async function internStockKeysInOrder(
  tx: AppDatabase,
  stamp: WriteStamp,
  wanted: readonly StockKeyDimensions[],
): Promise<Map<string, string>> {
  const unique = new Map<string, StockKeyDimensions>();
  for (const dimensions of wanted) {
    const identity = stockKeyIdentityText(dimensions);
    if (!unique.has(identity)) {
      unique.set(identity, dimensions);
    }
  }
  const ordered = [...unique.entries()].sort(([left], [right]) =>
    compareIdentityText(left, right),
  );
  const idsByIdentity = new Map<string, string>();
  for (const [identity, dimensions] of ordered) {
    const { id } = await internStockKey(tx, stamp, dimensions);
    idsByIdentity.set(identity, id);
  }
  return idsByIdentity;
}

/** The id for dimensions that were passed to `internStockKeysInOrder`. */
export function requireInternedKeyId(
  idsByIdentity: Map<string, string>,
  dimensions: StockKeyDimensions,
): string {
  const identity = stockKeyIdentityText(dimensions);
  const id = idsByIdentity.get(identity);
  if (id === undefined) {
    throw new Error(`Stock key was not interned for identity ${identity}.`);
  }
  return id;
}

async function findByDimensions(
  tx: AppDatabase,
  tenantId: string,
  dimensions: StockKeyDimensions,
): Promise<StockKeyRecord | null> {
  const rows = await tx
    .select()
    .from(stockKey)
    .where(
      and(
        eq(stockKey.tenantId, tenantId),
        eq(stockKey.branchId, dimensions.branchId),
        eq(stockKey.itemId, dimensions.itemId),
        dimensions.variantId === null
          ? isNull(stockKey.variantId)
          : eq(stockKey.variantId, dimensions.variantId),
        eq(stockKey.locationId, dimensions.locationId),
        dimensions.lotId === null ? isNull(stockKey.lotId) : eq(stockKey.lotId, dimensions.lotId),
        dimensions.serialId === null
          ? isNull(stockKey.serialId)
          : eq(stockKey.serialId, dimensions.serialId),
        dimensions.handlingUnitId === null
          ? isNull(stockKey.handlingUnitId)
          : eq(stockKey.handlingUnitId, dimensions.handlingUnitId),
        dimensions.segmentId === null
          ? isNull(stockKey.segmentId)
          : eq(stockKey.segmentId, dimensions.segmentId),
        eq(stockKey.status, dimensions.status),
        dimensions.statusReason === null
          ? isNull(stockKey.statusReason)
          : eq(stockKey.statusReason, dimensions.statusReason),
        eq(stockKey.ownerKind, dimensions.ownerKind),
        dimensions.ownerPartyId === null
          ? isNull(stockKey.ownerPartyId)
          : eq(stockKey.ownerPartyId, dimensions.ownerPartyId),
      ),
    )
    .limit(1);
  return rows[0] ? toRecord(rows[0]) : null;
}

function toRecord(row: typeof stockKey.$inferSelect): StockKeyRecord {
  const {
    id,
    branchId,
    itemId,
    variantId,
    locationId,
    lotId,
    serialId,
    handlingUnitId,
    segmentId,
    status,
    statusReason,
    ownerKind,
    ownerPartyId,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  } = row;
  return {
    id,
    branchId,
    itemId,
    variantId,
    locationId,
    lotId,
    serialId,
    handlingUnitId,
    segmentId,
    status,
    statusReason,
    ownerKind,
    ownerPartyId,
    version,
    createdAt,
    createdBy,
    updatedAt,
    updatedBy,
  };
}
