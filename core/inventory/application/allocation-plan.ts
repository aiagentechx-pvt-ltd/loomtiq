import {
  allocationErrors,
  materialRequestErrors,
  type allocationSkipReasons,
  type AllocationPolicyRef,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { compareDecimal, parseDecimal, plainString, subtractDecimal } from '@loomtiq/decimal';
import { WriteError, WriteErrorCode, writeErrorMessage } from '@loomtiq/write';
import { allocateStock } from '../domain/allocate-stock';
import type { AllocationCandidate, AllocationPolicy } from '../domain/allocation-policy';
import { isExpired } from '../domain/lot-expiry';
import {
  loadAllocationCandidates,
  loadAllocationLines,
  type AllocationCandidateRow,
  type AllocationLineRow,
} from '../infra/allocation-queries';
import { findLots } from '../infra/lot-repository';
import { refuseWith } from './line-support';
import type { InventoryPorts } from './ports';

const REQUEST_OPEN_STATE = 'open';
const ZERO = '0';

type SkipReason = (typeof allocationSkipReasons)[number];

/** What a plan needs from the host: unit codes and the policy pack. */
export type AllocationPorts = Pick<InventoryPorts, 'unitCodes' | 'allocationPolicy'>;

export interface PlanRequest {
  readonly requestLineIds: readonly string[];
  /** The date at the branch now. Called only when some stock of the items has an expiry date. */
  readonly readToday: () => Promise<string>;
}

interface PlannedTaken {
  stockKeyId: string;
  quantity: string;
}

interface PlannedSkipped extends PlannedTaken {
  reason: SkipReason;
}

export interface PlannedLine {
  requestLineId: string;
  branchId: string;
  policy: AllocationPolicyRef;
  unit: string;
  need: string;
  taken: PlannedTaken[];
  skipped: PlannedSkipped[];
  short: string;
}

export interface AllocationPlan {
  /** In the order they were allocated: needed-by date, request number, line number. */
  lines: PlannedLine[];
  /** The place of every stock key a line mentions. */
  places: ReadonlyMap<string, { id: string; code: string }>;
}

function earlierLineFirst(left: AllocationLineRow, right: AllocationLineRow): number {
  const byDate = left.neededBy.localeCompare(right.neededBy);
  if (byDate !== 0) {
    return byDate;
  }
  const byNumber = left.requestNumber.localeCompare(right.requestNumber);
  return byNumber !== 0 ? byNumber : left.lineNo - right.lineNo;
}

/** The policy the pack names as its default. Refused when the host gave no policies, never guessed. */
export function defaultPolicyOf(ports: AllocationPorts): AllocationPolicy {
  if (ports.allocationPolicy === undefined) {
    return refuseWith(allocationErrors.noAllocationPolicy, 'policy', 'none');
  }
  const pack = ports.allocationPolicy();
  const policy = pack.policies.find((candidate) => candidate.id === pack.defaultPolicyId);
  if (policy === undefined) {
    throw new Error(`The default allocation policy ${pack.defaultPolicyId} is not listed.`);
  }
  return policy;
}

/** A line is open need: what was asked, less what it already holds or had issued. Never below zero. */
function openNeedOf(line: AllocationLineRow): string {
  const open = subtractDecimal(line.requestedBase, line.claimedBase);
  return compareDecimal(open, ZERO) > 0 ? plainString(parseDecimal(open)) : ZERO;
}

function poolKey(branchId: string, itemId: string, variantId: string | null): string {
  return `${branchId}/${itemId}/${variantId ?? ''}`;
}

function poolsOf(rows: readonly AllocationCandidateRow[]): Map<string, AllocationCandidateRow[]> {
  const pools = new Map<string, AllocationCandidateRow[]>();
  for (const row of rows) {
    const key = poolKey(row.branchId, row.itemId, row.variantId);
    pools.set(key, [...(pools.get(key) ?? []), row]);
  }
  return pools;
}

function unitOf(codes: ReadonlyMap<string, string>, line: AllocationLineRow): string {
  const code = codes.get(line.baseUnitId);
  if (code === undefined) {
    throw new Error(
      `Item ${line.itemId} has base unit ${line.baseUnitId}, which has no unit code.`,
    );
  }
  return code;
}

interface StockLife {
  readonly expiryDateOf: ReadonlyMap<string, string>;
  /** Null when no stock of the plan has an expiry date, so nothing needs judging. */
  readonly today: string | null;
}

/** The expiry date by stock key. Sends no statement when no stock has a lot. */
async function stockLifeOf(
  tx: AppDatabase,
  rows: readonly AllocationCandidateRow[],
  readToday: PlanRequest['readToday'],
): Promise<StockLife> {
  const lots = await findLots(tx, [...new Set(rows.flatMap((row) => row.lotId ?? []))]);
  const expiryDateOf = new Map<string, string>();
  for (const { stockKeyId, lotId } of rows) {
    const expiryDate = lotId === null ? null : lots.get(lotId)?.expiryDate;
    if (expiryDate) {
      expiryDateOf.set(stockKeyId, expiryDate);
    }
  }
  return { expiryDateOf, today: expiryDateOf.size === 0 ? null : await readToday() };
}

/**
 * Stock is judged on the day the line needs it, or on today when that day has passed. Without dated
 * stock today was never read, and the day has no effect.
 */
export function judgingDayOf(
  line: Pick<AllocationLineRow, 'neededBy'>,
  today: string | null,
): string {
  return today !== null && today > line.neededBy ? today : line.neededBy;
}

interface LinePlanInput {
  line: AllocationLineRow;
  policy: AllocationPolicy;
  pool: readonly AllocationCandidateRow[];
  /** What is still free at each stock key; this call lowers it by what the line takes. */
  unreservedOf: Map<string, string>;
  unit: string;
  life: StockLife;
}

function candidateOf(input: LinePlanInput, row: AllocationCandidateRow): AllocationCandidate {
  const { line, life, unreservedOf } = input;
  const expiryDate = life.expiryDateOf.get(row.stockKeyId) ?? null;
  return {
    stockKeyId: row.stockKeyId,
    status: row.status,
    locationType: row.locationType,
    unreserved: unreservedOf.get(row.stockKeyId) ?? ZERO,
    inHandlingUnit: row.handlingUnitId !== null,
    firstInAt: row.firstInAt,
    expiryDate,
    expired: isExpired(expiryDate, judgingDayOf(line, life.today)),
  };
}

function planLine(input: LinePlanInput): PlannedLine {
  const { line, policy, unreservedOf } = input;
  const candidates = input.pool.map((row) => candidateOf(input, row));
  const freeBefore = new Map(
    candidates.map((candidate) => [candidate.stockKeyId, candidate.unreserved]),
  );
  const need = openNeedOf(line);
  const result = allocateStock(policy, need, candidates);
  for (const taken of result.taken) {
    unreservedOf.set(
      taken.stockKeyId,
      subtractDecimal(freeBefore.get(taken.stockKeyId) ?? ZERO, taken.quantity),
    );
  }
  return {
    requestLineId: line.lineId,
    branchId: line.branchId,
    policy: { id: policy.id, version: policy.version },
    unit: input.unit,
    need,
    taken: result.taken,
    skipped: result.skipped.map((skip) => ({
      ...skip,
      quantity: freeBefore.get(skip.stockKeyId) ?? ZERO,
    })),
    short: result.short,
  };
}

/**
 * Works out, line by line, which stock the policy would take. Stock an earlier line took is
 * not offered again to a later line. Reads only; the caller decides whether to hold anything.
 */
export async function planAllocation(
  tx: AppDatabase,
  ports: AllocationPorts,
  { requestLineIds, readToday }: PlanRequest,
): Promise<AllocationPlan> {
  const policy = defaultPolicyOf(ports);
  const found = await loadAllocationLines(tx, requestLineIds);
  if (found.length !== requestLineIds.length) {
    throw new WriteError(WriteErrorCode.notFound, writeErrorMessage(WriteErrorCode.notFound));
  }
  const notOpen = found.find((line) => line.requestState !== REQUEST_OPEN_STATE);
  if (notOpen !== undefined) {
    return refuseWith(materialRequestErrors.requestNotOpen, 'requestLineIds', notOpen.requestState);
  }
  const codes = await ports.unitCodes(tx, [...new Set(found.map((line) => line.baseUnitId))]);
  const rows = await loadAllocationCandidates(tx, {
    branchIds: [...new Set(found.map((line) => line.branchId))],
    itemIds: [...new Set(found.map((line) => line.itemId))],
  });
  const life = await stockLifeOf(tx, rows, readToday);
  const pools = poolsOf(rows);
  const unreservedOf = new Map(
    rows.map((row) => [row.stockKeyId, subtractDecimal(row.onHand, row.reserved)]),
  );
  const places = new Map(
    rows.map((row) => [row.stockKeyId, { id: row.locationId, code: row.locationCode }]),
  );

  const lines = [...found].sort(earlierLineFirst).map((line) =>
    planLine({
      line,
      policy,
      pool: pools.get(poolKey(line.branchId, line.itemId, line.variantId)) ?? [],
      unreservedOf,
      unit: unitOf(codes, line),
      life,
    }),
  );
  return { lines, places };
}
