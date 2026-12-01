/** Where received stock starts: on hold for an inspection, or ready to use. */
export interface ReceiptStatus {
  readonly status: 'available' | 'quality_hold';
  readonly statusReason: 'awaiting_qc' | null;
}

const ON_HOLD_FOR_INSPECTION: ReceiptStatus = {
  status: 'quality_hold',
  statusReason: 'awaiting_qc',
};

const AVAILABLE: ReceiptStatus = { status: 'available', statusReason: null };

/** The item's tracking policy decides. An item with no policy row needs no inspection. */
export function receiptStatus(inspectionRequired: boolean | null): ReceiptStatus {
  return inspectionRequired === true ? ON_HOLD_FOR_INSPECTION : AVAILABLE;
}
