import {
  waitingStatusPageSchema,
  waitingStatusQuerySchema,
  type WaitingStatusPage,
  type WaitingTerms,
} from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { money } from '@loomtiq/money';
import { isOfEarlierVisit } from '../domain/visit-of-receipt';
import {
  firstUnloadingStart,
  waitingCharge,
  waitingPhase,
  waitingSeconds,
} from '../domain/waiting-charge';
import { findFirstUnloadingStartsOfReceipts } from '../infra/measure-queries';
import {
  findConfirmations,
  findExpectedReceiptParties,
  findUnloadingStartsByExpectedReceipt,
} from '../infra/read-waiting-queries';
import {
  findSupplierWaitingTermsOf,
  type SupplierWaitingTermsRecord,
} from '../infra/supplier-waiting-terms-repository';
import { invalid } from './errors';
import { heldStopOf } from './gate-stop-summary';
import type { GateArrival, GateVisit, PurchasingPorts } from './ports';
import { parseQuery, readInScope, type PurchasingReadCaller } from './read-support';

interface Party {
  readonly supplierId: string;
  readonly branchId: string;
}

function termsKey(party: Party): string {
  return `${party.branchId}/${party.supplierId}`;
}

function termsOf(record: SupplierWaitingTermsRecord): WaitingTerms {
  return {
    freeMinutes: record.freeMinutes,
    ratePerHour: money(record.rateAmount, record.rateCurrency),
  };
}

interface ConfirmedPart {
  readonly expectedReceiptId: string;
  readonly confirmedAt: Date;
  /** What ties the part to its vehicle: its first unloading start, or its confirm time without one. */
  readonly anchor: Date;
}

async function findConfirmedParts(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<ConfirmedPart[]> {
  const confirmations = await findConfirmations(tx, expectedReceiptIds);
  const starts = await findFirstUnloadingStartsOfReceipts(
    tx,
    confirmations.map(({ goodsReceiptId }) => goodsReceiptId),
  );
  return confirmations.map(({ goodsReceiptId, expectedReceiptId, confirmedAt }) => ({
    expectedReceiptId,
    confirmedAt,
    anchor: starts.get(goodsReceiptId) ?? confirmedAt,
  }));
}

/**
 * Every expected receipt of the visit has a goods receipt confirmed since the vehicle came in. One
 * whose unloading started on an earlier visit does not count; without a start its confirm time
 * decides, so a part of an earlier vehicle received without the timer and confirmed late counts.
 */
function isEveryReceiptConfirmed(
  visit: GateArrival,
  confirmedParts: readonly ConfirmedPart[],
  visitsByReceipt: ReadonlyMap<string, readonly GateVisit[]>,
): boolean {
  return visit.expectedReceiptIds.every((id) =>
    confirmedParts.some(
      ({ expectedReceiptId, confirmedAt, anchor }) =>
        expectedReceiptId === id &&
        confirmedAt >= visit.gateInAt &&
        !isOfEarlierVisit(visit, visitsByReceipt.get(id) ?? [], anchor),
    ),
  );
}

interface StatusFacts {
  readonly expectedReceiptId: string;
  readonly visit: GateArrival;
  readonly terms: WaitingTerms | null;
  readonly firstStartAt: Date | null;
  readonly everyReceiptConfirmed: boolean;
  readonly now: Date;
  readonly stopReasonLabels: PurchasingPorts['gateStopReasonLabels'];
}

/** Time held at the gate is shown beside the waiting and never counted in it. */
export function waitingStatusOf(facts: StatusFacts) {
  const { visit, terms, firstStartAt, now } = facts;
  const seconds = waitingSeconds(visit.gateInAt, firstStartAt ?? now);
  const charge = terms ? waitingCharge(seconds, terms) : null;
  return {
    expectedReceiptId: facts.expectedReceiptId,
    gateVisitId: visit.gateVisitId,
    gateInAt: visit.gateInAt.toISOString(),
    gateOutAt: visit.gateOutAt?.toISOString() ?? null,
    asOf: now.toISOString(),
    phase: waitingPhase(firstStartAt, facts.everyReceiptConfirmed),
    terms,
    waitingSeconds: seconds,
    chargeableMinutes: charge?.chargeableMinutes ?? 0,
    amount: charge?.amount ?? null,
    heldStop: heldStopOf(visit, facts.stopReasonLabels),
  };
}

/**
 * The waiting so far of the newest gate visit of each asked expected receipt, as of the host's
 * clock. Waiting ends at the visit's first unloading start, otherwise now. Starts and confirmations
 * from before its gate-in, and late confirmations of an earlier vehicle's goods, are ignored. An
 * expected receipt that is not visible to the caller or has no visit has no row. The queries are
 * one per page.
 */
export async function readWaitingStatus(
  caller: PurchasingReadCaller,
  query: unknown,
): Promise<WaitingStatusPage> {
  const { expectedReceiptIds } = parseQuery(waitingStatusQuerySchema, query);
  if (!caller.now) {
    throw invalid('now', 'The host gave no clock, so the waiting status cannot be worked out.');
  }
  const now = caller.now();
  return readInScope(caller, async (tx) => {
    const parties = new Map(
      (await findExpectedReceiptParties(tx, expectedReceiptIds)).map((party) => [party.id, party]),
    );
    const arrivals = await caller.ports.findGateArrivals(tx, [...parties.keys()]);
    const visitReceiptIds = [
      ...new Set([...arrivals.values()].flatMap((visit) => visit.expectedReceiptIds)),
    ];
    const starts = await findUnloadingStartsByExpectedReceipt(tx, visitReceiptIds);
    const confirmedParts = await findConfirmedParts(tx, visitReceiptIds);
    const visitsByReceipt =
      (await caller.ports.findGateVisitsOfReceipts?.(tx, visitReceiptIds)) ??
      new Map<string, readonly GateVisit[]>();
    const terms = new Map(
      (await findSupplierWaitingTermsOf(tx, [...parties.values()])).map((record) => [
        termsKey(record),
        termsOf(record),
      ]),
    );
    const rows = expectedReceiptIds.flatMap((expectedReceiptId) => {
      const party = parties.get(expectedReceiptId);
      const visit = arrivals.get(expectedReceiptId);
      if (!party || !visit) {
        return [];
      }
      return waitingStatusOf({
        expectedReceiptId,
        visit,
        terms: terms.get(termsKey(party)) ?? null,
        firstStartAt: firstUnloadingStart(
          visit.expectedReceiptIds.map((id) => starts.get(id) ?? []),
          visit.gateInAt,
        ),
        everyReceiptConfirmed: isEveryReceiptConfirmed(visit, confirmedParts, visitsByReceipt),
        now,
        stopReasonLabels: caller.ports.gateStopReasonLabels,
      });
    });
    return waitingStatusPageSchema.parse({ rows });
  });
}
