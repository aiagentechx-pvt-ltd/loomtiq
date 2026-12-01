import { receiptStatus } from '../domain/receipt-status';

describe('receipt status', () => {
  it('INV-T14 TC4 holds stock for inspection only when the policy says so', () => {
    expect(receiptStatus(true)).toEqual({ status: 'quality_hold', statusReason: 'awaiting_qc' });
    expect(receiptStatus(false)).toEqual({ status: 'available', statusReason: null });
    expect(receiptStatus(null)).toEqual({ status: 'available', statusReason: null });
  });
});
