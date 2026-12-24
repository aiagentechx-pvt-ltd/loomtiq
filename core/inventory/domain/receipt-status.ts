/** Why stock is held until it is inspected. */
export const AWAITING_QC = 'awaiting_qc';

/** Where received stock starts: on hold for an inspection, or ready to use. */
export interface ReceiptStatus {
  readonly status: 'available' | 'quality_hold';
  readonly statusReason: typeof AWAITING_QC | null;
}

const ON_HOLD_FOR_INSPECTION: ReceiptStatus = {
  status: 'quality_hold',
  statusReason: AWAITING_QC,
};

const AVAILABLE: ReceiptStatus = { status: 'available', statusReason: null };

/**
 * The item's tracking policy or the receipt line's own request holds the stock.
 * No policy row and no request: ready to use.
 */
export function receiptStatus({
  inspectionRequired,
  holdForInspection,
}: {
  inspectionRequired: boolean | null;
  holdForInspection: boolean | undefined;
}): ReceiptStatus {
  return inspectionRequired === true || holdForInspection === true
    ? ON_HOLD_FOR_INSPECTION
    : AVAILABLE;
}
