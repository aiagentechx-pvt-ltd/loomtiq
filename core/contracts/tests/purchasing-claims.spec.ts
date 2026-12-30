import {
  settleSupplierClaimSchema,
  supplierClaimListQuerySchema,
  withdrawSupplierClaimSchema,
} from '../src/purchasing-claims';
import { saveGoodsReceiptDraftSchema } from '../src/purchasing-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const settling = {
  commandId: id,
  claimId: id,
  expectedVersion: 1,
  quantity: { value: '4', unit: 'EA' },
  settlement: { kind: 'settled_with_goods', goodsReceiptId: id },
};
const draftLine = {
  lineId: null,
  purchaseOrderLineId: id,
  countedQuantity: { value: '10', unit: 'EA' },
  toLocationId: id,
  lot: null,
  units: [],
  discrepancies: [],
};

function saveOf(line: object) {
  return saveGoodsReceiptDraftSchema.safeParse({
    commandId: id,
    supplierId: id,
    expectedReceiptId: null,
    deliveryNoteRef: null,
    vehicleRef: null,
    goodsReceiptId: null,
    expectedVersion: null,
    lines: [line],
  });
}

describe('settling and withdrawing a claim', () => {
  it('#2413 takes a goods receipt, or a reason without goods', () => {
    expect(settleSupplierClaimSchema.parse(settling)).toEqual(settling);
    const agreed = {
      ...settling,
      settlement: { kind: 'settled_without_goods', reason: 'Agreed.' },
    };
    expect(settleSupplierClaimSchema.parse(agreed)).toEqual(agreed);
  });

  it.each([
    ['without a goods receipt', { kind: 'settled_with_goods' }],
    ['without goods and without a reason', { kind: 'settled_without_goods', reason: ' ' }],
    ['as withdrawn', { kind: 'withdrawn', reason: 'Agreed.' }],
  ])('#2413 refuses a settlement %s', (_what, settlement) => {
    expect(settleSupplierClaimSchema.safeParse({ ...settling, settlement }).success).toBe(false);
  });

  it('#2413 refuses a withdrawal without a reason', () => {
    const withdrawal = { commandId: id, claimId: id, expectedVersion: 1 };
    expect(withdrawSupplierClaimSchema.safeParse({ ...withdrawal, reason: '' }).success).toBe(
      false,
    );
  });

  it('#2413 reads the states from a query string', () => {
    const query = supplierClaimListQuerySchema.parse({ statuses: 'open,partly_settled' });
    expect(query.statuses).toEqual(['open', 'partly_settled']);
    expect(supplierClaimListQuerySchema.safeParse({ statuses: 'closed' }).success).toBe(false);
  });
});

describe('the claims a draft line replaces', () => {
  it('#2413 TC7 a line that names none keeps its payload', () => {
    expect(saveOf(draftLine).data?.lines[0]).toEqual(draftLine);
  });

  it('#2413 refuses a claim named twice', () => {
    const replaced = { claimId: id, quantity: { value: '4', unit: 'EA' } };
    expect(saveOf({ ...draftLine, replacesClaims: [replaced] }).success).toBe(true);
    const twice = [replaced, { ...replaced, claimId: id.toUpperCase() }];
    expect(saveOf({ ...draftLine, replacesClaims: twice }).error?.issues[0]?.message).toBe(
      'A claim appears twice on one line.',
    );
  });
});
