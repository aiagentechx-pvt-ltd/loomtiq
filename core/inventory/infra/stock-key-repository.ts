import { and, eq, inArray, isNull } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, type WriteStamp } from '@loomtiq/write';
import {
  ownerKindSchema,
  stockKeyIdentityText,
  type StockKeyDimensions,
} from '../domain/stock-key';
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

/** Keys of one multi-row insert stay far under the driver's parameter limit. */
const MAX_KEYS_PER_INSERT = 1000;

function newKeyRow(stamp: WriteStamp, dimensions: StockKeyDimensions) {
  return {
    id: uuidv7(),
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
  };
}

function dimensionsOf(row: typeof stockKey.$inferSelect): StockKeyDimensions {
  return {
    branchId: row.branchId,
    itemId: row.itemId,
    variantId: row.variantId,
    locationId: row.locationId,
    lotId: row.lotId,
    serialId: row.serialId,
    handlingUnitId: row.handlingUnitId,
    segmentId: row.segmentId,
    status: row.status,
    statusReason: row.statusReason,
    ownerKind: ownerKindSchema.parse(row.ownerKind),
    ownerPartyId: row.ownerPartyId,
  };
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
  const inserted = await tx
    .insert(stockKey)
    .values(newKeyRow(stamp, dimensions))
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
 * Creates every missing stock key in identity-text order, so two postings that name the same new
 * keys cannot deadlock on insert. `stock_key_identity_uk` is `nullsNotDistinct`, so
 * `onConflictDoNothing` skips a key that exists, or that another transaction inserted first and
 * committed. One select then reads the keys of those items and places, matched by identity text.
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
  if (ordered.length === 0) {
    return new Map();
  }
  for (let start = 0; start < ordered.length; start += MAX_KEYS_PER_INSERT) {
    await tx
      .insert(stockKey)
      .values(
        ordered
          .slice(start, start + MAX_KEYS_PER_INSERT)
          .map(([, dimensions]) => newKeyRow(stamp, dimensions)),
      )
      .onConflictDoNothing();
  }
  const rows = await tx
    .select()
    .from(stockKey)
    .where(
      and(
        eq(stockKey.tenantId, stamp.tenantId),
        inArray(stockKey.itemId, [...new Set(ordered.map(([, { itemId }]) => itemId))]),
        inArray(stockKey.locationId, [...new Set(ordered.map(([, { locationId }]) => locationId))]),
      ),
    );
  const idByIdentity = new Map(
    rows.map((row) => [stockKeyIdentityText(dimensionsOf(row)), row.id]),
  );
  const idsByIdentity = new Map<string, string>();
  for (const [identity] of ordered) {
    const id = idByIdentity.get(identity);
    if (id === undefined) {
      throw new Error(`The stock key ${identity} was not visible after the insert.`);
    }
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
