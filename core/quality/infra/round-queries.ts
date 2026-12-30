import { and, eq, inArray } from 'drizzle-orm';
import { inspectMoreAction } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { StandardOfInspection } from './inspection-repository';
import { unitResult } from './result-schema';
import { disposition, inspection, inspectionRequest, inspectionUnit } from './schema';

/** An inspection of the same stock that was decided `inspect_more`, and what it was judged by. */
export interface EarlierRound {
  readonly requestId: string;
  readonly previousRequestId: string | null;
  readonly inspectionId: string;
  /** How many more units its decision asked for. */
  readonly furtherUnits: number;
  readonly standard: StandardOfInspection;
  readonly samplingSnapshot: string | null;
}

/** Whether a request was decided `inspect_more`: the request that follows it is a further round of its lot. */
export async function asksForFurtherUnits(tx: AppDatabase, requestId: string): Promise<boolean> {
  const found = await tx
    .select({ id: disposition.id })
    .from(disposition)
    .where(and(eq(disposition.requestId, requestId), eq(disposition.action, inspectMoreAction)))
    .limit(1);
  return found.length > 0;
}

/** Requests of a lot's further rounds, each with the request of the round before it. */
function selectRoundsBefore(tx: AppDatabase, requestIds: readonly string[]) {
  return tx
    .select({ id: inspectionRequest.id, previousId: disposition.requestId })
    .from(inspectionRequest)
    .innerJoin(
      disposition,
      and(
        eq(disposition.tenantId, inspectionRequest.tenantId),
        eq(disposition.branchId, inspectionRequest.branchId),
        eq(disposition.requestId, inspectionRequest.previousRequestId),
        eq(disposition.action, inspectMoreAction),
      ),
    )
    .where(inArray(inspectionRequest.id, [...requestIds]));
}

/**
 * The number of earlier rounds of each request; a first inspection has no entry. One statement for
 * each round of the lot that has most of them, whatever the number of requests.
 */
export async function countEarlierRounds(
  tx: AppDatabase,
  requestIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const counts = new Map<string, number>();
  /** For each request, the round that the walk back has reached; a lot leaves it at its first round. */
  let reachedRoundOf = new Map(requestIds.map((id) => [id, id]));
  while (reachedRoundOf.size > 0) {
    // Each pass goes one round back for every request at once.
    const found = await selectRoundsBefore(tx, [...new Set(reachedRoundOf.values())]);
    const previousOf = new Map(found.map(({ id, previousId }) => [id, previousId]));
    const before = new Map<string, string>();
    for (const [requestId, roundId] of reachedRoundOf) {
      const previousId = previousOf.get(roundId);
      if (previousId !== undefined) {
        before.set(requestId, previousId);
        counts.set(requestId, (counts.get(requestId) ?? 0) + 1);
      }
    }
    reachedRoundOf = before;
  }
  return counts;
}

/** The request before this one when its decision asked for more units; null when it did not. */
async function findRoundBefore(tx: AppDatabase, requestId: string) {
  const followed = tx
    .select({ id: inspectionRequest.previousRequestId })
    .from(inspectionRequest)
    .where(eq(inspectionRequest.id, requestId));
  const [found] = await tx
    .select({
      requestId: inspection.requestId,
      previousRequestId: inspectionRequest.previousRequestId,
      inspectionId: inspection.id,
      furtherUnits: disposition.furtherUnits,
      standard: {
        standardCode: inspection.standardCode,
        standardVersion: inspection.standardVersion,
        packVersion: inspection.packVersion,
        methodKey: inspection.methodKey,
        methodVersion: inspection.methodVersion,
        minimumUnits: inspection.minimumUnits,
        paramsSnapshot: inspection.paramsSnapshot,
      },
      samplingSnapshot: inspection.samplingSnapshot,
    })
    .from(inspection)
    .innerJoin(inspectionRequest, eq(inspectionRequest.id, inspection.requestId))
    .innerJoin(
      disposition,
      and(
        eq(disposition.tenantId, inspection.tenantId),
        eq(disposition.branchId, inspection.branchId),
        eq(disposition.requestId, inspection.requestId),
      ),
    )
    .where(and(inArray(inspection.requestId, followed), eq(disposition.action, inspectMoreAction)))
    .limit(1);
  return found ?? null;
}

/**
 * The rounds before a request, newest first; empty for the first inspection of a lot. One statement
 * for each round and one to find that there is no other: every round needs a person's decision, so
 * there are few.
 */
export async function findEarlierRounds(
  tx: AppDatabase,
  requestId: string,
): Promise<readonly EarlierRound[]> {
  const rounds: EarlierRound[] = [];
  let before = await findRoundBefore(tx, requestId);
  while (before) {
    const { requestId: roundRequestId, furtherUnits, ...round } = before;
    if (furtherUnits === null) {
      throw new Error(`The decision on request ${roundRequestId} asks for no number of units.`);
    }
    rounds.push({ ...round, requestId: roundRequestId, furtherUnits });
    before = await findRoundBefore(tx, roundRequestId);
  }
  return rounds;
}

/** What an earlier round said of a unit. */
export interface EarlierResult {
  /** 1 for the first inspection of the lot. */
  readonly round: number;
  readonly verdict: string;
}

/** The result of each stock key that these rounds judged, in one statement: a unit is inspected once. */
export async function findEarlierResults(
  tx: AppDatabase,
  rounds: readonly EarlierRound[],
): Promise<ReadonlyMap<string, EarlierResult>> {
  if (rounds.length === 0) {
    return new Map();
  }
  const roundById = new Map(
    rounds.map((earlier, index) => [earlier.inspectionId, rounds.length - index]),
  );
  const judged = await tx
    .select({
      inspectionId: inspectionUnit.inspectionId,
      stockKeyId: inspectionUnit.stockKeyId,
      verdict: unitResult.verdict,
    })
    .from(unitResult)
    .innerJoin(inspectionUnit, eq(inspectionUnit.id, unitResult.unitId))
    .where(inArray(inspectionUnit.inspectionId, [...roundById.keys()]));
  return new Map(
    judged.flatMap(({ inspectionId, stockKeyId, verdict }) => {
      const round = roundById.get(inspectionId);
      return round === undefined ? [] : [[stockKeyId, { round, verdict }] as const];
    }),
  );
}
