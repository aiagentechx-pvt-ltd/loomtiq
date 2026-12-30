import type { ExpectedReceiptDetail, Quantity, SupplierClaim } from '@loomtiq/contracts';
import type { DiscrepancyDraft } from './discrepancy-form';
import type { ClosedBefore } from './receiving-tolerance';

/** How much of a claim these goods replace, as typed so far. */
export interface TypedReplacement {
  claimId: string;
  quantityValue: string;
}

/** One order line of the delivery, or one lot of it, as the receiving screen edits it. */
export interface ReceivingLineState {
  purchaseOrderLineId: string;
  /** False for a line that only the draft names; nothing of it can be kept open. */
  onExpectedReceipt: boolean;
  purchaseOrderNumber: string | null;
  /** Null when the purchase order was not read. */
  lineNumber: number | null;
  variantLabel: string | null;
  /** The lot's place among the lots counted of this order line; null when it is counted once. */
  lotPosition: number | null;
  lineId: string | null;
  item: { code: string; name: string };
  expectedQuantity: Quantity;
  openQuantity: Quantity;
  /** What the delivery declared and what was closed of it before; null when the server does not say. */
  closedBefore: ClosedBefore | null;
  countedValue: string;
  lotCode: string;
  /** The lot's dates are asked for, and sent, only for an item tracked by lot. */
  trackedByLot: boolean;
  manufactureDate: string | null;
  expiryDate: string | null;
  toLocationId: string;
  declaredUnits: ExpectedReceiptDetail['lines'][number]['units'];
  discrepancies: DiscrepancyDraft[];
  /** The earlier claims of the order line that goods can still settle; the same on each of its lots. */
  openClaims: readonly SupplierClaim[];
  /** The claims these goods replace, each with the quantity as typed. */
  replacesClaims: readonly TypedReplacement[];
  toleranceResult: 'within' | 'over' | 'under';
  needsApproval: boolean;
}
