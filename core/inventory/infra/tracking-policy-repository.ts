import { and, eq, inArray, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import { balance, stockKey, trackingPolicy } from './schema';

/** The inspection flag of each item that has a policy row; items with none are absent. */
export async function findInspectionRequiredForItems(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, boolean>> {
  if (itemIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      itemId: trackingPolicy.itemId,
      inspectionRequired: trackingPolicy.inspectionRequired,
    })
    .from(trackingPolicy)
    .where(inArray(trackingPolicy.itemId, [...itemIds]));
  return new Map(rows.map((row) => [row.itemId, row.inspectionRequired]));
}

/** Sets the flag, creating the policy row for the item or bumping its version. */
export async function upsertInspectionRequired(
  tx: AppDatabase,
  stamp: WriteStamp,
  policy: { itemId: string; inspectionRequired: boolean },
): Promise<void> {
  await tx
    .insert(trackingPolicy)
    .values({ id: uuidv7(), ...stampInsert(stamp), ...policy })
    .onConflictDoUpdate({
      target: [trackingPolicy.tenantId, trackingPolicy.itemId],
      set: {
        inspectionRequired: policy.inspectionRequired,
        ...stampUpdate(stamp),
        version: sql`${trackingPolicy.version} + 1`,
      },
    });
}

export interface TrackingDimensions {
  lotTracked: boolean;
  expiryRequired: boolean;
  handlingUnitTracked: boolean;
}

function untracked(): TrackingDimensions {
  return { lotTracked: false, expiryRequired: false, handlingUnitTracked: false };
}

/**
 * The three tracking flags for each item. An item with no policy row is not tracked.
 * One query for the whole list.
 */
export async function findTrackingDimensionsForItems(
  tx: AppDatabase,
  itemIds: readonly string[],
): Promise<ReadonlyMap<string, TrackingDimensions>> {
  const dimensions = new Map<string, TrackingDimensions>();
  for (const itemId of itemIds) {
    dimensions.set(itemId, untracked());
  }
  if (dimensions.size === 0) {
    return dimensions;
  }
  const rows = await tx
    .select({
      itemId: trackingPolicy.itemId,
      lotTracked: trackingPolicy.lotTracked,
      expiryRequired: trackingPolicy.expiryRequired,
      handlingUnitTracked: trackingPolicy.handlingUnitTracked,
    })
    .from(trackingPolicy)
    .where(inArray(trackingPolicy.itemId, [...dimensions.keys()]));
  for (const row of rows) {
    dimensions.set(row.itemId, {
      lotTracked: row.lotTracked,
      expiryRequired: row.expiryRequired,
      handlingUnitTracked: row.handlingUnitTracked,
    });
  }
  return dimensions;
}

/** Sets the three flags, creating the policy row for the item or bumping its version. */
export async function upsertTrackingDimensions(
  tx: AppDatabase,
  stamp: WriteStamp,
  policy: { itemId: string } & TrackingDimensions,
): Promise<void> {
  await tx
    .insert(trackingPolicy)
    .values({ id: uuidv7(), ...stampInsert(stamp), ...policy })
    .onConflictDoUpdate({
      target: [trackingPolicy.tenantId, trackingPolicy.itemId],
      set: {
        lotTracked: policy.lotTracked,
        expiryRequired: policy.expiryRequired,
        handlingUnitTracked: policy.handlingUnitTracked,
        ...stampUpdate(stamp),
        version: sql`${trackingPolicy.version} + 1`,
      },
    });
}

type DimensionChange = 'on' | 'off' | null;

/** On turns the flag on (stock that lacks the dimension strands); off turns it off. */
function lacksOrCarries(column: SQLWrapper, direction: DimensionChange): SQL {
  if (direction === 'on') {
    return sql`${column} is null`;
  }
  if (direction === 'off') {
    return sql`${column} is not null`;
  }
  return sql`false`;
}

function readStrandedField(value: unknown): 'lotTracked' | 'handlingUnitTracked' | null {
  if (
    value === 'lotTracked' ||
    value === 'handlingUnitTracked' ||
    value === null ||
    value === undefined
  ) {
    return value ?? null;
  }
  throw new Error(`Stranded dimension query returned ${String(value)}.`);
}

/**
 * The field whose change would strand on-hand stock, or null.
 * Lot is named when both a lot change and a handling-unit change would strand stock.
 * One query: stock keys whose stripe balances sum to a non-zero quantity.
 */
export async function findStrandedDimension(
  tx: AppDatabase,
  itemId: string,
  change: { lotChange: DimensionChange; handlingUnitChange: DimensionChange },
): Promise<'lotTracked' | 'handlingUnitTracked' | null> {
  const nonzero = tx
    .select({
      tenantId: balance.tenantId,
      stockKeyId: balance.stockKeyId,
    })
    .from(balance)
    .groupBy(balance.tenantId, balance.stockKeyId)
    .having(sql`sum(${balance.qtyBase}) <> 0`)
    .as('nonzero_balance');
  const lotWouldStrand = lacksOrCarries(stockKey.lotId, change.lotChange);
  const handlingUnitWouldStrand = lacksOrCarries(
    stockKey.handlingUnitId,
    change.handlingUnitChange,
  );
  const [row] = await tx
    .select({
      strandedField: sql<string | null>`case
        when bool_or(${lotWouldStrand}) then 'lotTracked'
        when bool_or(${handlingUnitWouldStrand}) then 'handlingUnitTracked'
        else null
      end`,
    })
    .from(stockKey)
    .innerJoin(
      nonzero,
      and(eq(nonzero.tenantId, stockKey.tenantId), eq(nonzero.stockKeyId, stockKey.id)),
    )
    .where(eq(stockKey.itemId, itemId));
  return readStrandedField(row?.strandedField);
}
