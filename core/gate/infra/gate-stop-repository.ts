import { and, count, desc, eq, inArray, lt, lte, or, sql } from 'drizzle-orm';
import type { GateStopStatus } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
import type { StopCursor } from '../domain/page-cursor';
import { gateStop, gateStopExpectedReceipt, gateStopPhoto } from './schema';

export interface NewGateStop {
  branchId: string;
  vehicleRef: string;
  driverName: string;
  /** A vehicle turned away at once is written decided: the decision repeats the stop's own person, instant, reason and note. */
  status: Exclude<GateStopStatus, 'let_in'>;
  reasonCode: string;
  note: string | null;
  expectedReceiptIds: readonly string[];
  photoFileIds: readonly string[];
  stoppedBy: { id: string; name: string };
  /** Its instant is the stop's. */
  stamp: WriteStamp;
}

function decisionOf(stop: NewGateStop) {
  return stop.status === 'held'
    ? {}
    : {
        decidedById: stop.stoppedBy.id,
        decidedByName: stop.stoppedBy.name,
        decidedAt: stop.stamp.at,
        decisionReasonCode: stop.reasonCode,
        decisionNote: stop.note,
      };
}

/** Writes the stop, one link per expected receipt (open while the vehicle is held) and its photos. Returns the stop id. */
export async function insertGateStop(tx: AppDatabase, stop: NewGateStop): Promise<string> {
  const id = uuidv7();
  const stamp = stampInsert({ ...stop.stamp, version: 1 });
  await tx.insert(gateStop).values({
    ...stamp,
    id,
    branchId: stop.branchId,
    vehicleRef: stop.vehicleRef,
    driverName: stop.driverName,
    status: stop.status,
    reasonCode: stop.reasonCode,
    note: stop.note,
    stoppedById: stop.stoppedBy.id,
    stoppedByName: stop.stoppedBy.name,
    stoppedAt: stop.stamp.at,
    ...decisionOf(stop),
  });
  const childOf = () => ({ ...stamp, id: uuidv7(), branchId: stop.branchId, gateStopId: id });
  if (stop.expectedReceiptIds.length > 0) {
    await tx.insert(gateStopExpectedReceipt).values(
      stop.expectedReceiptIds.map((expectedReceiptId) => ({
        ...childOf(),
        expectedReceiptId,
        open: stop.status === 'held',
      })),
    );
  }
  if (stop.photoFileIds.length > 0) {
    await tx
      .insert(gateStopPhoto)
      .values(stop.photoFileIds.map((attachmentId) => ({ ...childOf(), attachmentId })));
  }
  return id;
}

export interface StopLinkRow {
  gateStopId: string;
  expectedReceiptId: string;
}

const stopLinkColumns = {
  gateStopId: gateStopExpectedReceipt.gateStopId,
  expectedReceiptId: gateStopExpectedReceipt.expectedReceiptId,
};

export type StopRow = typeof gateStop.$inferSelect;

export async function findStopById(tx: AppDatabase, id: string): Promise<StopRow | undefined> {
  const [row] = await tx.select().from(gateStop).where(eq(gateStop.id, id));
  return row;
}

export type StopSummaryRow = Pick<StopRow, 'id' | 'reasonCode' | 'stoppedAt'>;

/** Why and when these stops began. One query. */
export function findStopsByIds(
  tx: AppDatabase,
  gateStopIds: readonly string[],
): Promise<StopSummaryRow[]> {
  return tx
    .select({
      id: gateStop.id,
      reasonCode: gateStop.reasonCode,
      stoppedAt: gateStop.stoppedAt,
    })
    .from(gateStop)
    .where(inArray(gateStop.id, [...gateStopIds]));
}

interface StopsOfBranch {
  readonly branchId: string;
  readonly status: GateStopStatus;
}

const hasStatusAtBranch = ({ branchId, status }: StopsOfBranch) =>
  and(eq(gateStop.branchId, branchId), eq(gateStop.status, status));

/** The rows that come after the cursor in newest-first order; every row when there is no cursor. */
function startsAfter(cursor: StopCursor | undefined) {
  if (cursor === undefined) {
    return undefined;
  }
  const stoppedAt = new Date(cursor.stoppedAt);
  // The bound repeats the first term of the row comparison so stopped_at is an index condition.
  return and(
    lte(gateStop.stoppedAt, stoppedAt),
    or(
      lt(gateStop.stoppedAt, stoppedAt),
      and(eq(gateStop.stoppedAt, stoppedAt), lt(gateStop.id, cursor.gateStopId)),
    ),
  );
}

/** The stops of one status, newest first; the id breaks a tie (UUIDv7 grows with time). */
export function findStops(
  tx: AppDatabase,
  page: StopsOfBranch & { after: StopCursor | undefined; limit: number },
): Promise<StopRow[]> {
  return tx
    .select()
    .from(gateStop)
    .where(and(hasStatusAtBranch(page), startsAfter(page.after)))
    .orderBy(desc(gateStop.stoppedAt), desc(gateStop.id))
    .limit(page.limit);
}

/** How many stops of one status the branch has, whatever page is being read. One query. */
export async function countStops(tx: AppDatabase, wanted: StopsOfBranch): Promise<number> {
  const [row] = await tx.select({ stops: count() }).from(gateStop).where(hasStatusAtBranch(wanted));
  if (!row) {
    throw new Error(
      `The count of stops with status ${wanted.status} at branch ${wanted.branchId} was not read.`,
    );
  }
  return row.stops;
}

/** The expected receipts of these stops, in the order they were recorded. One query. */
export function findStopReceiptLinks(
  tx: AppDatabase,
  gateStopIds: readonly string[],
): Promise<StopLinkRow[]> {
  return tx
    .select(stopLinkColumns)
    .from(gateStopExpectedReceipt)
    .where(inArray(gateStopExpectedReceipt.gateStopId, [...gateStopIds]))
    .orderBy(gateStopExpectedReceipt.id);
}

/** The photo ids of these stops, in the order they were recorded. One query. */
export function findStopPhotos(
  tx: AppDatabase,
  gateStopIds: readonly string[],
): Promise<{ gateStopId: string; attachmentId: string }[]> {
  return tx
    .select({ gateStopId: gateStopPhoto.gateStopId, attachmentId: gateStopPhoto.attachmentId })
    .from(gateStopPhoto)
    .where(inArray(gateStopPhoto.gateStopId, [...gateStopIds]))
    .orderBy(gateStopPhoto.id);
}

/** Every stop that names one of these expected receipts, with the receipt it names. One query. */
export function findStopLinksOfReceipts(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<(StopLinkRow & Pick<StopRow, 'status' | 'reasonCode' | 'stoppedAt' | 'decidedAt'>)[]> {
  return tx
    .select({
      ...stopLinkColumns,
      status: gateStop.status,
      reasonCode: gateStop.reasonCode,
      stoppedAt: gateStop.stoppedAt,
      decidedAt: gateStop.decidedAt,
    })
    .from(gateStopExpectedReceipt)
    .innerJoin(
      gateStop,
      and(
        eq(gateStop.tenantId, gateStopExpectedReceipt.tenantId),
        eq(gateStop.id, gateStopExpectedReceipt.gateStopId),
      ),
    )
    .where(inArray(gateStopExpectedReceipt.expectedReceiptId, [...expectedReceiptIds]));
}

export interface StopDecision {
  gateStopId: string;
  branchId: string;
  status: Exclude<GateStopStatus, 'held'>;
  /** Why the vehicle is turned away. Null for one that is let in. */
  reasonCode: string | null;
  note: string | null;
  decidedBy: { id: string; name: string };
  /** Its instant is the decision's. */
  stamp: WriteStamp;
}

/**
 * Decides a held stop of this branch and frees its expected receipts for a new stop. The state is
 * the guard: a stop that was decided already is left alone, and undefined is returned. A decision is
 * never earlier than its stop, also when another server with a slower clock records it.
 */
export async function decideStop(
  tx: AppDatabase,
  decision: StopDecision,
): Promise<{ stoppedAt: Date; decidedAt: Date | null } | undefined> {
  const stamp = stampUpdate(decision.stamp);
  const [decided] = await tx
    .update(gateStop)
    .set({
      ...stamp,
      version: sql`${gateStop.version} + 1`,
      status: decision.status,
      decidedById: decision.decidedBy.id,
      decidedByName: decision.decidedBy.name,
      decidedAt: sql`greatest(${gateStop.stoppedAt}, ${decision.stamp.at.toISOString()}::timestamptz)`,
      decisionReasonCode: decision.reasonCode,
      decisionNote: decision.note,
    })
    .where(
      and(
        eq(gateStop.id, decision.gateStopId),
        eq(gateStop.branchId, decision.branchId),
        eq(gateStop.status, 'held'),
      ),
    )
    .returning({ stoppedAt: gateStop.stoppedAt, decidedAt: gateStop.decidedAt });
  if (decided) {
    await tx
      .update(gateStopExpectedReceipt)
      .set({ ...stamp, open: false, version: sql`${gateStopExpectedReceipt.version} + 1` })
      .where(eq(gateStopExpectedReceipt.gateStopId, decision.gateStopId));
  }
  return decided;
}

/** The held stops that name one of these expected receipts. One query. */
export function findOpenStopLinks(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<StopLinkRow[]> {
  return tx
    .select(stopLinkColumns)
    .from(gateStopExpectedReceipt)
    .where(
      and(
        inArray(gateStopExpectedReceipt.expectedReceiptId, [...expectedReceiptIds]),
        eq(gateStopExpectedReceipt.open, true),
      ),
    );
}
