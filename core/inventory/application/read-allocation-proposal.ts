import {
  allocationProposalQuerySchema,
  allocationProposalSchema,
  type AllocationProposal,
} from '@loomtiq/contracts';
import {
  planAllocation,
  type AllocationPlan,
  type AllocationPorts,
  type PlannedLine,
} from './allocation-plan';
import { parseQuery, readInScope, type InventoryReader } from './read-deps';

function toProposalLine(line: PlannedLine, places: AllocationPlan['places']) {
  const placeOf = (stockKeyId: string) => {
    const place = places.get(stockKeyId);
    if (place === undefined) {
      throw new Error(`Stock key ${stockKeyId} is in a proposal but has no place.`);
    }
    return place;
  };
  const quantityOf = (value: string) => ({ value, unit: line.unit });
  return {
    requestLineId: line.requestLineId,
    policy: line.policy,
    need: quantityOf(line.need),
    taken: line.taken.map((taken) => ({
      stockKeyId: taken.stockKeyId,
      location: placeOf(taken.stockKeyId),
      quantity: quantityOf(taken.quantity),
    })),
    skipped: line.skipped.map((skipped) => ({
      stockKeyId: skipped.stockKeyId,
      location: placeOf(skipped.stockKeyId),
      quantity: quantityOf(skipped.quantity),
      reason: skipped.reason,
    })),
    short: quantityOf(line.short),
  };
}

interface ProposalAsk {
  readonly query: unknown;
  /** The date at the branch now, which expiry dates are judged on. */
  readonly today: string;
}

/** What the policy would hold for each request line, and why other stock was left out. Holds nothing. */
export async function readAllocationProposal(
  reader: InventoryReader,
  ports: AllocationPorts,
  { query, today }: ProposalAsk,
): Promise<AllocationProposal> {
  const parsed = parseQuery(allocationProposalQuerySchema, query);
  return readInScope(reader, async (tx) => {
    const plan = await planAllocation(tx, ports, {
      requestLineIds: parsed.requestLineIds,
      readToday: async () => today,
    });
    return allocationProposalSchema.parse({
      lines: plan.lines.map((line) => toProposalLine(line, plan.places)),
    });
  });
}
