import {
  ownerKindSchema,
  ownerKinds,
  stockKeyIdentityText,
  type StockKeyDimensions,
} from '../domain/stock-key';

const baseDimensions: StockKeyDimensions = {
  branchId: 'branch-1',
  itemId: 'item-1',
  variantId: null,
  locationId: 'location-1',
  lotId: null,
  serialId: null,
  handlingUnitId: null,
  segmentId: null,
  status: 'available',
  statusReason: null,
  ownerKind: 'own',
  ownerPartyId: null,
};

describe('ownerKinds', () => {
  it('INV-T12 TC13 lists exactly the three owner kinds', () => {
    expect([...ownerKinds]).toEqual(['own', 'vendor_consigned', 'customer_supplied']);
    expect(ownerKindSchema.safeParse('own').success).toBe(true);
    expect(ownerKindSchema.safeParse('leased').success).toBe(false);
  });
});

describe('stockKeyIdentityText', () => {
  it('INV-T36 TC4 equal dimensions share text; one change or null vs empty differs', () => {
    const left = stockKeyIdentityText(baseDimensions);
    const right = stockKeyIdentityText({ ...baseDimensions });
    expect(left).toBe(right);

    expect(stockKeyIdentityText({ ...baseDimensions, itemId: 'item-2' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, variantId: 'variant-1' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, locationId: 'location-2' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, lotId: 'lot-1' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, serialId: 'serial-1' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, handlingUnitId: 'hu-1' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, segmentId: 'segment-1' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, status: 'quality_hold' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, statusReason: 'awaiting_qc' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, ownerKind: 'vendor_consigned' })).not.toBe(
      left,
    );
    expect(stockKeyIdentityText({ ...baseDimensions, ownerPartyId: 'party-1' })).not.toBe(left);
    expect(stockKeyIdentityText({ ...baseDimensions, branchId: 'branch-2' })).not.toBe(left);

    expect(stockKeyIdentityText({ ...baseDimensions, statusReason: '' })).not.toBe(
      stockKeyIdentityText({ ...baseDimensions, statusReason: null }),
    );
  });
});
