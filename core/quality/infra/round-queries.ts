import { and, eq, inArray } from 'drizzle-orm';
import { inspectMoreAction } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import type { StandardOfInspection } from './inspection-repository';
import { unitResult } from './result-schema';
import { disposition, inspection, inspectionRequest, inspectionUnit } from './schema';

/** An inspection of the same stock that was decided `inspect_more`, and what it was judged by. */
export interface EarlierRound {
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

/** The request before this one when its decision asked for more units; null when it did not. */
async function findRoundBefore(tx: AppDatabase, requestId: string) {
  const followed = tx
    .select({ id: inspectionRequest.previousRequestId })
    .from(inspectionRequest)
    .where(eq(inspectionRequest.id, requestId));
  const [found] = await tx
    .select({
      requestId: inspection.requestId,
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
    rounds.push({ ...round, furtherUnits });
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
