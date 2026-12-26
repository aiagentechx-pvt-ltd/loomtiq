import { arrivalPackagesSchema, type ArrivalPackages } from '@loomtiq/contracts';
import { newestReceipt, stageOf } from '../domain/inbound-stage';
import { findUnconfirmedReceipts } from '../infra/arrival-package-queries';
import { countDeclaredPackagesByType, findLiveReceiptsOf } from '../infra/read-queries';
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
    // Confirmed by someone else after the open receipts were read, or a stage with no figure.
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

/** The declared packages of the active branch that are not confirmed yet, by how far their delivery is. */
export async function readArrivalPackages(caller: PurchasingReadCaller): Promise<ArrivalPackages> {
  const businessDate = await businessDateFor(caller);
  const { arrivalFrom, arrivalTo } = nextSevenDaysFrom(businessDate);
  return readInScope(caller, async (tx) => {
    const receipts = await findUnconfirmedReceipts(tx, activeBranchOf(caller));
    const ids = receipts.map(({ id }) => id);
    const declared = await countDeclaredPackagesByType(tx, ids);
    const goodsReceipts = byExpectedReceipt(await findLiveReceiptsOf(tx, ids));
    const arrivals = await caller.ports.findGateArrivals(tx, ids);
    const packages = { expectedNextSevenDays: 0, atGateOrUnloading: 0, receiptOpen: 0 };
    for (const { id, expectedArrivalDate } of receipts) {
      const figure = figureOf({
        stage: stageOf(newestReceipt(goodsReceipts.get(id) ?? [])),
        isGatedIn: arrivals.has(id),
        isDueInNextSevenDays:
          expectedArrivalDate >= arrivalFrom && expectedArrivalDate <= arrivalTo,
      });
      if (figure) {
        const byType = declared.get(id) ?? [];
        packages[figure] += byType.reduce((total, { count }) => total + count, 0);
      }
    }
    return arrivalPackagesSchema.parse(packages);
  });
}
