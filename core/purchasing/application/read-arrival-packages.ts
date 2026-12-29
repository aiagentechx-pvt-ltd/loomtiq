import { arrivalPackagesSchema, type ArrivalPackages } from '@loomtiq/contracts';
import { stageOf } from '../domain/inbound-stage';
import { findUnfinishedReceipts } from '../infra/arrival-package-queries';
import { countPackagesOfRest } from '../infra/package-scan-queries';
import { countDeclaredPackagesByType, findLiveReceiptsOf } from '../infra/read-queries';
import { findReceiptsWithRest } from '../infra/read-stage-queries';
import { activeBranchOf, businessDateFor, nextSevenDaysFrom } from './arrival-window';
import { readInScope, type PurchasingReadCaller } from './read-support';

interface Arrival {
  /** A string, because the contract may list a stage before this module handles it. */
  readonly stage: string;
  readonly isGatedIn: boolean;
  readonly isDueInNextSevenDays: boolean;
}

/** The one figure that counts the packages of this expected receipt; null when none does. */
export function figureOf(arrival: Arrival): keyof ArrivalPackages | null {
  switch (arrival.stage) {
    case 'expected':
      if (arrival.isGatedIn) {
        return 'atGateOrUnloading';
      }
      return arrival.isDueInNextSevenDays ? 'expectedNextSevenDays' : null;
    case 'unloading':
      return 'atGateOrUnloading';
    case 'in_review':
      return 'receiptOpen';
    // A rest that nobody is receiving, or confirmed by someone else after the receipts were read.
    default:
      return null;
  }
}

type LiveReceipt = Awaited<ReturnType<typeof findLiveReceiptsOf>>[number];

function byExpectedReceipt(receipts: readonly LiveReceipt[]) {
  const grouped = new Map<string | null, LiveReceipt[]>();
  for (const receipt of receipts) {
    const known = grouped.get(receipt.expectedReceiptId) ?? [];
    known.push(receipt);
    grouped.set(receipt.expectedReceiptId, known);
  }
  return grouped;
}

const totalOf = (byType: readonly { count: number }[]): number =>
  byType.reduce((total, { count }) => total + count, 0);

/**
 * The declared packages of the active branch that are not confirmed yet, by how far their delivery is.
 * Of a delivery received in part only the packages of its rest count.
 */
export async function readArrivalPackages(caller: PurchasingReadCaller): Promise<ArrivalPackages> {
  const businessDate = await businessDateFor(caller);
  const { arrivalFrom, arrivalTo } = nextSevenDaysFrom(businessDate);
  return readInScope(caller, async (tx) => {
    const receipts = await findUnfinishedReceipts(tx, activeBranchOf(caller));
    const ids = receipts.map(({ id }) => id);
    const declared = await countDeclaredPackagesByType(tx, ids);
    const withRest = await findReceiptsWithRest(tx, ids);
    const ofRest = await countPackagesOfRest(tx, ids);
    const goodsReceipts = byExpectedReceipt(await findLiveReceiptsOf(tx, ids));
    const arrivals = await caller.ports.findGateArrivals(tx, ids);
    const packages = { expectedNextSevenDays: 0, atGateOrUnloading: 0, receiptOpen: 0 };
    for (const { id, expectedArrivalDate } of receipts) {
      const hasRest = withRest.has(id);
      const figure = figureOf({
        stage: stageOf({ receipts: goodsReceipts.get(id) ?? [], hasRest }),
        isGatedIn: arrivals.has(id),
        isDueInNextSevenDays:
          expectedArrivalDate >= arrivalFrom && expectedArrivalDate <= arrivalTo,
      });
      if (figure) {
        packages[figure] += hasRest ? (ofRest.get(id) ?? 0) : totalOf(declared.get(id) ?? []);
      }
    }
    return arrivalPackagesSchema.parse(packages);
  });
}
