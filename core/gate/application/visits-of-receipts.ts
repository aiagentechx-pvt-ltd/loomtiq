import type { AppDatabase } from '@loomtiq/db';
import { findVisitLinks, type VisitLinkRow } from '../infra/gate-visit-repository';

/** One of the visits that name an expected receipt. */
export interface GateVisitOfReceipt {
  readonly gateVisitId: string;
  readonly gateInAt: Date;
  /** Null while the vehicle is on site. */
  readonly gateOutAt: Date | null;
  /** Every expected receipt of the visit, the asked one included. */
  readonly expectedReceiptIds: readonly string[];
}

/** The id breaks a tie in the same instant: ids are UUIDv7, so the smaller one is earlier. */
function byGateIn(visit: GateVisitOfReceipt, other: GateVisitOfReceipt): number {
  const gateInDifference = visit.gateInAt.getTime() - other.gateInAt.getTime();
  if (gateInDifference !== 0) {
    return gateInDifference;
  }
  return visit.gateVisitId < other.gateVisitId ? -1 : 1;
}

/** The expected receipts each visit brings, by visit id. */
function groupReceiptIdsByVisit(links: readonly VisitLinkRow[]): Map<string, Set<string>> {
  const receiptIdsByVisit = new Map<string, Set<string>>();
  for (const link of links) {
    const receiptIds = receiptIdsByVisit.get(link.gateVisitId) ?? new Set<string>();
    receiptIdsByVisit.set(link.gateVisitId, receiptIds.add(link.visitReceiptId));
  }
  return receiptIdsByVisit;
}

/**
 * Every visit of each expected receipt id, oldest gate-in first, in the caller's scope. A delivery
 * received in parts has one visit for each part. An expected receipt with no visit is left out.
 */
export async function findGateVisitsOfReceipts(
  tx: AppDatabase,
  expectedReceiptIds: readonly string[],
): Promise<ReadonlyMap<string, readonly GateVisitOfReceipt[]>> {
  if (expectedReceiptIds.length === 0) {
    return new Map();
  }
  const links = await findVisitLinks(tx, expectedReceiptIds);
  const receiptIdsByVisit = groupReceiptIdsByVisit(links);
  const visitsByReceipt = new Map<string, GateVisitOfReceipt[]>();
  for (const link of links) {
    // A visit has one row for each receipt it brings: the asked receipt's own row stands for it.
    if (link.visitReceiptId !== link.wantedReceiptId) {
      continue;
    }
    const visits = visitsByReceipt.get(link.wantedReceiptId) ?? [];
    visits.push({
      gateVisitId: link.gateVisitId,
      gateInAt: link.gateInAt,
      gateOutAt: link.gateOutAt,
      expectedReceiptIds: [...(receiptIdsByVisit.get(link.gateVisitId) ?? [])],
    });
    visitsByReceipt.set(link.wantedReceiptId, visits);
  }
  for (const visits of visitsByReceipt.values()) {
    visits.sort(byGateIn);
  }
  return visitsByReceipt;
}
