import type { ExpectedReceiptDetail, GoodsReceiptLine, Quantity } from '@loomtiq/contracts';
import type { DiscrepancyDraft } from './discrepancy-form';

/** One expected-receipt line as the receiving screen edits it. */
export interface ReceivingLineState {
  purchaseOrderLineId: string;
  purchaseOrderNumber: string | null;
  /** Null when the purchase order could not be read. */
  lineNumber: number | null;
  variantLabel: string | null;
  lineId: string | null;
  item: { code: string; name: string };
  expectedQuantity: Quantity;
  openQuantity: Quantity;
  countedValue: string;
  lotCode: string;
  /** The lot of the saved draft with its dates. They are sent again only while `lotCode` still names it. */
  savedLot: GoodsReceiptLine['lot'];
  toLocationId: string;
  declaredUnits: ExpectedReceiptDetail['lines'][number]['units'];
  discrepancies: DiscrepancyDraft[];
  toleranceResult: 'within' | 'over' | 'under';
  needsApproval: boolean;
}
