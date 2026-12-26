import { and, eq, inArray, sql } from 'drizzle-orm';
import type { GateStopStatus } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { stampInsert, stampUpdate, type WriteStamp } from '@loomtiq/write';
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

export type StopRow = typeof gateStop.$inferSelect;

export async function findStopById(tx: AppDatabase, id: string): Promise<StopRow | undefined> {
  const [row] = await tx.select().from(gateStop).where(eq(gateStop.id, id));
  return row;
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

export interface OpenStopLinkRow {
  gateStopId: string;
  expectedReceiptId: string;
}

/** The held stops that name one of these expected receipts. One query. */
export function findOpenStopLinks(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<OpenStopLinkRow[]> {
  return tx
    .select({
      gateStopId: gateStopExpectedReceipt.gateStopId,
      expectedReceiptId: gateStopExpectedReceipt.expectedReceiptId,
    })
    .from(gateStopExpectedReceipt)
    .where(
      and(
        inArray(gateStopExpectedReceipt.expectedReceiptId, [...expectedReceiptIds]),
        eq(gateStopExpectedReceipt.open, true),
      ),
    );
}
