import { receiptStatus } from '../domain/receipt-status';

describe('receipt status', () => {
  it('INV-T14 TC4 holds stock for inspection only when the policy says so', () => {
    expect(receiptStatus({ inspectionRequired: true, holdForInspection: undefined })).toEqual({
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
    expect(receiptStatus({ inspectionRequired: false, holdForInspection: undefined })).toEqual({
      status: 'available',
      statusReason: null,
    });
    expect(receiptStatus({ inspectionRequired: null, holdForInspection: undefined })).toEqual({
      status: 'available',
      statusReason: null,
    });
  });

  it('#829 TC1 holds a line the receipt marks for inspection when the item has no policy', () => {
    expect(receiptStatus({ inspectionRequired: null, holdForInspection: true })).toEqual({
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
  });

  it('#829 TC2 holds a marked line even when the policy says no inspection', () => {
    expect(receiptStatus({ inspectionRequired: false, holdForInspection: true })).toEqual({
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
  });

  it('#829 TC3 leaves the policy to decide when the line is not marked', () => {
    expect(receiptStatus({ inspectionRequired: true, holdForInspection: undefined })).toEqual({
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
    expect(receiptStatus({ inspectionRequired: true, holdForInspection: false })).toEqual({
      status: 'quality_hold',
      statusReason: 'awaiting_qc',
    });
    expect(receiptStatus({ inspectionRequired: false, holdForInspection: false })).toEqual({
      status: 'available',
      statusReason: null,
    });
    expect(receiptStatus({ inspectionRequired: null, holdForInspection: undefined })).toEqual({
      status: 'available',
      statusReason: null,
    });
  });
});
