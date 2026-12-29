import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  gte,
  inArray,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { AppDatabase } from '@loomtiq/db';
import {
  lookUpMovementLines,
  type MovementLineRecord,
  type MovementLineRow,
} from './movement-line-lookups';
import type { MovementCursor } from '../domain/page-cursor';
import { movement, movementLine } from './schema';

export interface MovementHeaderRow {
  readonly movementId: string;
  readonly movementType: string;
  readonly postedAt: Date;
  readonly businessDate: string;
  readonly postedById: string;
  readonly postedByName: string;
  readonly reasonCode: string | null;
  readonly note: string | null;
  readonly sourceDocumentType: string | null;
  readonly sourceDocumentId: string | null;
  readonly sourceDocumentCode: string | null;
  readonly reversalOf: string | null;
}

const headerColumns = {
  movementId: movement.id,
  movementType: movement.movementType,
  postedAt: movement.postedAt,
  businessDate: movement.businessDate,
  postedById: movement.createdBy,
  postedByName: movement.postedByName,
  reasonCode: movement.reasonCode,
  note: movement.note,
  sourceDocumentType: movement.sourceDocumentType,
  sourceDocumentId: movement.sourceDocumentId,
  sourceDocumentCode: movement.sourceDocumentCode,
  reversalOf: movement.reversalOf,
};

const lineColumns = {
  id: movementLine.id,
  movementId: movementLine.movementId,
  lineNumber: movementLine.lineNumber,
  fromStockKeyId: movementLine.fromStockKeyId,
  toStockKeyId: movementLine.toStockKeyId,
  quantityValue: movementLine.quantityValue,
  quantityUnit: movementLine.quantityUnit,
  baseQuantity: movementLine.baseQuantity,
};

/**
 * How many movements one statement reads the lines of, and how many lines one round of lookups
 * serves. Each id is a parameter, and PostgreSQL takes at most 65,535 of them in one statement; 500
 * stays far below that, and reads most documents in one batch.
 */
const BATCH_SIZE = 500;

function batchesOf<Entry>(entries: readonly Entry[]): Entry[][] {
  const batches: Entry[][] = [];
  for (let start = 0; start < entries.length; start += BATCH_SIZE) {
    batches.push(entries.slice(start, start + BATCH_SIZE));
  }
  return batches;
}

export async function findMovementHeader(
  tx: AppDatabase,
  movementId: string,
): Promise<MovementHeaderRow | null> {
  const rows = await tx
    .select(headerColumns)
    .from(movement)
    .where(eq(movement.id, movementId))
    .limit(1);
  return rows[0] ?? null;
}

function movementCursorCondition(cursor: MovementCursor | undefined): SQL | undefined {
  if (cursor === undefined) {
    return undefined;
  }
  const postedAt = new Date(cursor.postedAt);
  // The bound repeats the first term of the row comparison so posted_at is an index condition.
  return and(
    lte(movement.postedAt, postedAt),
    or(
      lt(movement.postedAt, postedAt),
      and(eq(movement.postedAt, postedAt), lt(movement.id, cursor.movementId)),
    ),
  );
}

/** The type and the business dates the list was asked for. A missing field filters nothing. */
export interface MovementListFilter {
  readonly after: MovementCursor | undefined;
  readonly limit: number;
  readonly movementType?: string | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
}

function movementListCondition(filter: MovementListFilter): SQL | undefined {
  return and(
    movementCursorCondition(filter.after),
    filter.movementType === undefined ? undefined : eq(movement.movementType, filter.movementType),
    filter.from === undefined ? undefined : gte(movement.businessDate, filter.from),
    filter.to === undefined ? undefined : lte(movement.businessDate, filter.to),
  );
}

/** One page of movement headers, newest first, ties by id: keyset on (posted instant, id). */
export function pageMovements(
  tx: AppDatabase,
  filter: MovementListFilter,
): Promise<MovementHeaderRow[]> {
  return tx
    .select(headerColumns)
    .from(movement)
    .where(movementListCondition(filter))
    .orderBy(desc(movement.postedAt), desc(movement.id))
    .limit(filter.limit);
}

/** Lines per movement, from one grouped query. */
export async function lineCountsByMovement(
  tx: AppDatabase,
  movementIds: readonly string[],
): Promise<Map<string, number>> {
  if (movementIds.length === 0) {
    return new Map();
  }
  const rows = await tx
    .select({
      movementId: movementLine.movementId,
      lineCount: sql<number>`count(*)::int`.mapWith(Number),
    })
    .from(movementLine)
    .where(inArray(movementLine.movementId, [...movementIds]))
    .groupBy(movementLine.movementId);
  return new Map(rows.map((row) => [row.movementId, row.lineCount]));
}

export async function countMovementLines(tx: AppDatabase, movementId: string): Promise<number> {
  const rows = await tx
    .select({ lineCount: count() })
    .from(movementLine)
    .where(eq(movementLine.movementId, movementId));
  return rows[0]?.lineCount ?? 0;
}

/** The driving query: one page of movement_line columns only, in line-number order. */
function pageMovementLineRecords(
  tx: AppDatabase,
  filter: { movementId: string; afterLineNumber: number | undefined; limit: number },
): Promise<MovementLineRecord[]> {
  return tx
    .select(lineColumns)
    .from(movementLine)
    .where(
      and(
        eq(movementLine.movementId, filter.movementId),
        filter.afterLineNumber === undefined
          ? undefined
          : gt(movementLine.lineNumber, filter.afterLineNumber),
      ),
    )
    .orderBy(asc(movementLine.lineNumber))
    .limit(filter.limit);
}

/** Movements of one document, oldest first, by the index on the source document. */
export function findMovementsOfDocument(
  tx: AppDatabase,
  document: { readonly type: string; readonly id: string },
): Promise<MovementHeaderRow[]> {
  return tx
    .select(headerColumns)
    .from(movement)
    .where(
      and(
        eq(movement.sourceDocumentType, document.type),
        eq(movement.sourceDocumentId, document.id),
      ),
    )
    .orderBy(asc(movement.postedAt), asc(movement.id));
}

/**
 * All the lines of several movements, by movement id and never a join to them. The lines of one
 * movement come together, in line number order.
 */
export async function findLinesOfMovements(
  tx: AppDatabase,
  movementIds: readonly string[],
): Promise<MovementLineRow[]> {
  const lineBatches: MovementLineRecord[][] = [];
  for (const batchIds of batchesOf(movementIds)) {
    lineBatches.push(
      await tx
        .select(lineColumns)
        .from(movementLine)
        .where(inArray(movementLine.movementId, batchIds))
        .orderBy(asc(movementLine.movementId), asc(movementLine.lineNumber)),
    );
  }
  const rowBatches: MovementLineRow[][] = [];
  for (const batch of batchesOf(lineBatches.flat())) {
    rowBatches.push(await lookUpMovementLines(tx, batch));
  }
  return rowBatches.flat();
}

/** One page of a movement's lines, one driving query plus id-list lookups, never a join. */
export async function pageMovementLines(
  tx: AppDatabase,
  filter: { movementId: string; afterLineNumber: number | undefined; limit: number },
): Promise<MovementLineRow[]> {
  const lines = await pageMovementLineRecords(tx, filter);
  if (lines.length === 0) {
    return [];
  }
  return lookUpMovementLines(tx, lines);
}
