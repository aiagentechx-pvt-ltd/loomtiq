import { arrivalPackagesSchema, type ArrivalPackages, type InboundStage } from '@loomtiq/contracts';
import { newestReceipt, stageOf } from '../domain/inbound-stage';
import { findOpenDeclarations } from '../infra/arrival-package-queries';
import { findLiveReceiptsOf } from '../infra/read-queries';
import { activeBranchOf, businessDateFor, nextSevenDaysFrom } from './arrival-window';
import { readInScope, type PurchasingReadCaller } from './read-support';

interface Arrival {
  readonly stage: InboundStage;
  readonly isGatedIn: boolean;
  readonly isDueInNextSevenDays: boolean;
}

/** The one figure that counts the packages of this expected receipt; null when none does. */
function figureOf(arrival: Arrival): keyof ArrivalPackages | null {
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
    // Confirmed by someone else after the open declarations were read.
    case 'confirmed':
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
    const declarations = await findOpenDeclarations(tx, activeBranchOf(caller));
    const ids = declarations.map(({ expectedReceiptId }) => expectedReceiptId);
    const goodsReceipts = byExpectedReceipt(await findLiveReceiptsOf(tx, ids));
    const arrivals = await caller.ports.findGateArrivals(tx, ids);
    const packages = { expectedNextSevenDays: 0, atGateOrUnloading: 0, receiptOpen: 0 };
    for (const { expectedReceiptId, expectedArrivalDate, packageCount } of declarations) {
      const figure = figureOf({
        stage: stageOf(newestReceipt(goodsReceipts.get(expectedReceiptId) ?? [])),
        isGatedIn: arrivals.has(expectedReceiptId),
        isDueInNextSevenDays:
          expectedArrivalDate >= arrivalFrom && expectedArrivalDate <= arrivalTo,
      });
      if (figure) {
        packages[figure] += packageCount;
      }
    }
    return arrivalPackagesSchema.parse(packages);
  });
}
