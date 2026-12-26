import { and, asc, eq, inArray, isNull, ne, notExists, or, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { AppDatabase } from '@loomtiq/db';
import type { MovementHeaderRow } from './movement-queries';
import { location, movement, movementLine, stockKey } from './schema';

const PRODUCTION_KEY = 'production';

/** Each id is one parameter, and PostgreSQL takes at most 65,535 of them in one statement. */
const MAX_MOVEMENTS_PER_STATEMENT = 10_000;

/** The lot whose inputs are asked, with its item: stock keys are indexed by item, not by lot. */
export interface TracedLot {
  readonly id: string;
  readonly itemId: string;
}

/** The places of the caller's branches that production output comes from and consumption goes to. */
export interface ProductionEnds {
  readonly outputPlaceIds: readonly string[];
  readonly consumptionPlaceIds: readonly string[];
}

/** A consumed line of a production movement. */
export interface ConsumedLineRow {
  readonly movementId: string;
  readonly itemId: string;
  readonly lotId: string | null;
  readonly handlingUnitId: string | null;
  readonly quantityValue: string;
  readonly quantityUnit: string;
}

/** A production movement and the document it names. */
export type ProductionMovementRow = Pick<
  MovementHeaderRow,
  'movementId' | 'sourceDocumentType' | 'sourceDocumentId' | 'sourceDocumentCode'
> & { readonly branchId: string };

const productionMovementColumns = {
  movementId: movement.id,
  sourceDocumentType: movement.sourceDocumentType,
  sourceDocumentId: movement.sourceDocumentId,
  sourceDocumentCode: movement.sourceDocumentCode,
  branchId: movement.branchId,
};

export async function findProductionEnds(tx: AppDatabase): Promise<ProductionEnds> {
  const rows = await tx
    .select({ id: location.id, locationType: location.locationType })
    .from(location)
    .where(inArray(location.locationType, ['production_output', 'consumption']));
  const idsOfType = (type: string) =>
    rows.filter((row) => row.locationType === type).map((row) => row.id);
  return {
    outputPlaceIds: idsOfType('production_output'),
    consumptionPlaceIds: idsOfType('consumption'),
  };
}

/**
 * Leaves out a movement that was reversed, but not the reversal itself. The lot trace never meets
 * one: its type is not `production`, and its lines go into the output place, not out of it. A query
 * over other movements that must not count the reversal either asks for `reversal_of` to be null too.
 */
export function isNotReversed(tx: AppDatabase): SQL {
  const reversal = alias(movement, 'reversal');
  return notExists(
    tx
      .select({ id: reversal.id })
      .from(reversal)
      .where(
        and(
          eq(reversal.tenantId, movement.tenantId),
          eq(reversal.branchId, movement.branchId),
          eq(reversal.reversalOf, movement.id),
        ),
      ),
  );
}

/**
 * The movements that made the lot and still stand, oldest first: a line leaves the output place with
 * it. The place decides, not the lot alone, because a line that consumes the lot names it too.
 */
export function findMovementsThatMade(
  tx: AppDatabase,
  lot: TracedLot,
  outputPlaceIds: readonly string[],
): Promise<ProductionMovementRow[]> {
  const madeIn = tx
    .select({ id: movementLine.movementId })
    .from(movementLine)
    .innerJoin(stockKey, eq(stockKey.id, movementLine.fromStockKeyId))
    .where(
      and(
        eq(stockKey.itemId, lot.itemId),
        eq(stockKey.lotId, lot.id),
        inArray(stockKey.locationId, [...outputPlaceIds]),
      ),
    );
  return tx
    .select(productionMovementColumns)
    .from(movement)
    .where(and(inArray(movement.id, madeIn), isNotReversed(tx)))
    .orderBy(asc(movement.id));
}

/** Equal for two movements when `namesDocumentOf` matches the same document for both. */
function documentKeyOf(row: ProductionMovementRow): string {
  if (row.sourceDocumentId !== null) {
    return JSON.stringify([row.sourceDocumentType, row.sourceDocumentId]);
  }
  return JSON.stringify([row.sourceDocumentType, row.branchId, row.sourceDocumentCode]);
}

/** One movement for each document the movements name. */
function onePerDocument(movements: readonly ProductionMovementRow[]): ProductionMovementRow[] {
  return [...new Map(movements.map((row) => [documentKeyOf(row), row])).values()];
}

/**
 * A document with no id is known by its code, and only in its branch: two branches may type the
 * same. A production report always names a type and a code; '' only fits the nullable columns, and
 * matches nothing.
 */
function namesDocumentOf(row: ProductionMovementRow): SQL | undefined {
  const sameType = eq(movement.sourceDocumentType, row.sourceDocumentType ?? '');
  if (row.sourceDocumentId !== null) {
    return and(sameType, eq(movement.sourceDocumentId, row.sourceDocumentId));
  }
  return and(
    sameType,
    isNull(movement.sourceDocumentId),
    eq(movement.sourceDocumentCode, row.sourceDocumentCode ?? ''),
    eq(movement.branchId, row.branchId),
  );
}

/** The other production movements that name a document of the given ones and still stand, oldest first. */
export async function findMovementsOfSameDocuments(
  tx: AppDatabase,
  movements: readonly ProductionMovementRow[],
): Promise<ProductionMovementRow[]> {
  if (movements.length === 0) {
    return [];
  }
  const rows = await tx
    .select(productionMovementColumns)
    .from(movement)
    .where(
      and(
        eq(movement.movementType, PRODUCTION_KEY),
        or(...onePerDocument(movements).map(namesDocumentOf)),
        isNotReversed(tx),
      ),
    )
    .orderBy(asc(movement.id));
  const knownIds = new Set(movements.map((row) => row.movementId));
  return rows.filter((row) => !knownIds.has(row.movementId));
}

interface ConsumedLinesFilter {
  readonly movements: readonly ProductionMovementRow[];
  readonly consumptionPlaceIds: readonly string[];
  /** Lines that consume this lot are left out: a lot is no input of itself. */
  readonly exceptLotId?: string;
  readonly limit: number;
}

/**
 * The first consumed lines of the movements, in movement and line order. The movements come as
 * ids, not as a subquery: row-level security makes the planner expect one consumed line, and it
 * then compared every line with every movement (15 s at 65,000 lines; #531). One statement for
 * each 10,000 movements, and no more once the limit is reached.
 */
export async function findConsumedLines(
  tx: AppDatabase,
  { movements, consumptionPlaceIds, exceptLotId, limit }: ConsumedLinesFilter,
): Promise<ConsumedLineRow[]> {
  const found: ConsumedLineRow[] = [];
  for (
    let start = 0;
    start < movements.length && found.length < limit;
    start += MAX_MOVEMENTS_PER_STATEMENT
  ) {
    const chunk = movements.slice(start, start + MAX_MOVEMENTS_PER_STATEMENT);
    const lines = await tx
      .select({
        movementId: movementLine.movementId,
        itemId: stockKey.itemId,
        lotId: stockKey.lotId,
        handlingUnitId: stockKey.handlingUnitId,
        quantityValue: movementLine.quantityValue,
        quantityUnit: movementLine.quantityUnit,
      })
      .from(movementLine)
      .innerJoin(stockKey, eq(stockKey.id, movementLine.toStockKeyId))
      .where(
        and(
          inArray(
            movementLine.movementId,
            chunk.map((row) => row.movementId),
          ),
          inArray(stockKey.locationId, [...consumptionPlaceIds]),
          exceptLotId === undefined
            ? undefined
            : or(isNull(stockKey.lotId), ne(stockKey.lotId, exceptLotId)),
        ),
      )
      .orderBy(asc(movementLine.movementId), asc(movementLine.lineNumber))
      .limit(limit - found.length);
    found.push(...lines);
  }
  return found;
}
