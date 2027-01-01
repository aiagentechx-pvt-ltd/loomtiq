import {
  handlingUnitInputSchema,
  inventoryCommandErrors,
  inventoryCommandLimits,
  inventoryCommandMessages,
  lotInputSchema,
} from '../src/inventory-commands';
import {
  lifeSpanLimits,
  lotConversionErrors,
  recordAttributesCommandSchema,
  setTrackingDimensionsSchema,
  shelfLifeErrors,
  trackingDimensionsResultSchema,
  trackingErrors,
  trackingMessages,
} from '../src/inventory-tracking-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const partyId = '0199b2a0-7c31-7abc-8def-000000000011';

type Failure = { error?: { issues: { path: PropertyKey[]; message: string }[] } };

const issuesOf = (result: Failure) => result.error?.issues ?? [];
const issuePaths = (result: Failure) => issuesOf(result).map((issue) => issue.path.join('.'));
const issueMessages = (result: Failure) => issuesOf(result).map((issue) => issue.message);

const measuredAttribute = (index: number) => ({
  code: `attr_${index}`,
  value: '1',
  source: 'measured' as const,
});

describe('inventory tracking contracts', () => {
  it('INV-M2-T02 TC1 accepts a full lot, defaults code-only fields, and refuses bad dates and attributes', () => {
    const fullLot = {
      code: 'LOT-1',
      originPartyId: partyId,
      originLotCode: 'SUP-99',
      manufactureDate: '2026-01-01',
      expiryDate: '2026-12-31',
      retestDate: '2026-06-01',
      attributes: [{ code: 'moisture', value: '0.5', source: 'measured' as const }],
    };
    expect(lotInputSchema.parse(fullLot)).toEqual(fullLot);

    expect(lotInputSchema.parse({ code: 'LOT-2' })).toEqual({
      code: 'LOT-2',
      originPartyId: null,
      originLotCode: null,
      manufactureDate: null,
      expiryDate: null,
      retestDate: null,
      attributes: [],
    });

    const reversedDates = lotInputSchema.safeParse({
      code: 'LOT-3',
      manufactureDate: '2026-12-31',
      expiryDate: '2026-01-01',
    });
    expect(issuePaths(reversedDates)).toContain('expiryDate');
    expect(issueMessages(reversedDates)).toContain(inventoryCommandMessages.lotDatesReversed);

    const tooManyAttributes = lotInputSchema.safeParse({
      code: 'LOT-4',
      attributes: Array.from({ length: inventoryCommandLimits.attributesMax + 1 }, (_, index) =>
        measuredAttribute(index),
      ),
    });
    expect(issueMessages(tooManyAttributes)).toContain(inventoryCommandMessages.attributesTooMany);

    const repeatedAttribute = lotInputSchema.safeParse({
      code: 'LOT-5',
      attributes: [
        { code: 'shade', value: 'A', source: 'measured' as const },
        { code: 'shade', value: 'B', source: 'measured' as const },
      ],
    });
    expect(issueMessages(repeatedAttribute)).toContain(inventoryCommandMessages.attributeRepeated);

    const badDate = lotInputSchema.safeParse({ code: 'LOT-6', expiryDate: '2026-13-01' });
    expect(issuePaths(badDate)).toContain('expiryDate');
  });

  it('INV-M2-T02 TC2 refuses a handling unit without a code and a parent without typeKey', () => {
    expect(handlingUnitInputSchema.safeParse({ typeKey: 'pallet' }).success).toBe(false);
    expect(handlingUnitInputSchema.safeParse({ code: null, typeKey: 'pallet' }).success).toBe(
      false,
    );

    expect(handlingUnitInputSchema.parse({ code: 'HU-1', typeKey: 'carton' })).toEqual({
      code: 'HU-1',
      typeKey: 'carton',
      parent: null,
      attributes: [],
    });

    const missingParentType = handlingUnitInputSchema.safeParse({
      code: 'HU-2',
      typeKey: 'carton',
      parent: { code: 'PLT-1' },
    });
    expect(issuePaths(missingParentType).some((path) => path.startsWith('parent'))).toBe(true);
  });

  it('INV-M2-T02 TC3 refuses expiry without lot tracking and drops an unknown serial flag', () => {
    const invalidPolicy = setTrackingDimensionsSchema.safeParse({
      commandId: id,
      itemId: id,
      lotTracked: false,
      expiryRequired: true,
      handlingUnitTracked: false,
    });
    expect(issuePaths(invalidPolicy)).toContain('expiryRequired');
    expect(issueMessages(invalidPolicy)).toContain(trackingMessages.expiryNeedsLot);

    const parsed = setTrackingDimensionsSchema.parse({
      commandId: id,
      itemId: id,
      lotTracked: true,
      expiryRequired: true,
      handlingUnitTracked: true,
      serialTracked: true,
    });
    expect(parsed).toEqual({
      commandId: id,
      itemId: id,
      lotTracked: true,
      expiryRequired: true,
      handlingUnitTracked: true,
    });
    expect(parsed).not.toHaveProperty('serialTracked');
  });

  it('INV-M2-T02 TC4 refuses record-attributes without values, for serial targets, or with supplier source', () => {
    const base = {
      commandId: id,
      target: { kind: 'lot' as const, id },
      reasonCode: 'receipt',
    };

    const noValues = recordAttributesCommandSchema.safeParse({ ...base, attributes: [] });
    expect(issueMessages(noValues)).toContain(trackingMessages.attributesRequired);

    const serialTarget = recordAttributesCommandSchema.safeParse({
      ...base,
      target: { kind: 'serial', id },
      attributes: [measuredAttribute(0)],
    });
    expect(issuePaths(serialTarget).some((path) => path.includes('kind'))).toBe(true);

    const supplierSource = recordAttributesCommandSchema.safeParse({
      ...base,
      attributes: [{ code: 'shade', value: 'A', source: 'supplier' as const }],
    });
    expect(issueMessages(supplierSource)).toContain(trackingMessages.measuredOnly);

    expect(
      recordAttributesCommandSchema.parse({
        ...base,
        attributes: [measuredAttribute(0)],
      }),
    ).toEqual({
      commandId: id,
      target: { kind: 'lot', id },
      reasonCode: 'receipt',
      attributes: [measuredAttribute(0)],
    });
  });

  it('INV-M2-T02 TC6 keeps tracking error codes distinct from each other and from inventory command errors', () => {
    const trackingCodes = Object.values(trackingErrors).map((entry) => entry.code);
    const inventoryCodes = Object.values(inventoryCommandErrors).map((entry) => entry.code);
    const allCodes = [...trackingCodes, ...inventoryCodes];
    expect(new Set(allCodes).size).toBe(allCodes.length);
  });
});

describe('shelf life on the tracking policy', () => {
  const lotTrackedPolicy = {
    commandId: id,
    itemId: id,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
  };
  const twoYears = { amount: 24, unit: 'month' as const };
  const lifeFields = ['shelfLife', 'receiptMinimumLife', 'dispatchMinimumLife'] as const;

  it('#1540 TC1 parses a command without the life fields as sent, and a result without them reads null', () => {
    expect(setTrackingDimensionsSchema.parse(lotTrackedPolicy)).toEqual(lotTrackedPolicy);
    expect(trackingDimensionsResultSchema.parse(lotTrackedPolicy)).toEqual({
      ...lotTrackedPolicy,
      shelfLife: null,
      receiptMinimumLife: null,
      dispatchMinimumLife: null,
      lotConversion: null,
    });
  });

  it.each(lifeFields)(
    '#1540 TC2 takes days or months in %s and refuses any other life',
    (field) => {
      const policyWith = (life: unknown) =>
        setTrackingDimensionsSchema.safeParse({ ...lotTrackedPolicy, [field]: life });

      expect(policyWith(twoYears).success).toBe(true);
      expect(policyWith({ amount: lifeSpanLimits.amountMax, unit: 'day' }).success).toBe(true);

      for (const amount of [0, -1, 1.5, '6', lifeSpanLimits.amountMax + 1]) {
        expect(issuePaths(policyWith({ amount, unit: 'day' })), `amount ${amount}`).toEqual([
          `${field}.amount`,
        ]);
      }
      expect(issuePaths(policyWith({ amount: 1, unit: 'year' }))).toEqual([`${field}.unit`]);
    },
  );

  it.each(lifeFields)('#1540 TC3 refuses %s on an item that is not tracked by lot', (field) => {
    const untracked = { ...lotTrackedPolicy, lotTracked: false };
    const refused = setTrackingDimensionsSchema.safeParse({ ...untracked, [field]: twoYears });

    expect(issuePaths(refused)).toEqual([field]);
    expect(issueMessages(refused)).toEqual([trackingMessages.lifeNeedsLot]);
    expect(setTrackingDimensionsSchema.safeParse({ ...untracked, [field]: null }).success).toBe(
      true,
    );
  });

  it('#1540 TC5 names each shelf-life refusal with its own code', () => {
    expect(Object.values(shelfLifeErrors).map((refusal) => refusal.code)).toEqual([
      'stock_expired',
      'receipt_life_too_short',
      'dispatch_life_too_short',
    ]);
  });
});

describe('lot conversion on the tracking policy', () => {
  const policy = {
    commandId: id,
    itemId: id,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
  };
  const conversion = { otherUnit: 'LTR', attributeCode: 'density', direction: 'multiply' };

  it('#1563 TC1 parses a command without a lot conversion, and keeps a named one or null on the command and the result', () => {
    expect(setTrackingDimensionsSchema.parse(policy)).toEqual(policy);
    expect(trackingDimensionsResultSchema.parse(policy).lotConversion).toBeNull();

    for (const lotConversion of [conversion, { ...conversion, direction: 'divide' }, null]) {
      const named = { ...policy, lotConversion };
      expect(setTrackingDimensionsSchema.parse(named).lotConversion).toEqual(lotConversion);
      expect(trackingDimensionsResultSchema.parse(named).lotConversion).toEqual(lotConversion);
    }
  });

  it('#1563 TC2 refuses a lot conversion without a direction or with an unknown one', () => {
    const { direction: _omitted, ...withoutDirection } = conversion;

    for (const lotConversion of [withoutDirection, { ...conversion, direction: 'multiplied' }]) {
      const refused = setTrackingDimensionsSchema.safeParse({ ...policy, lotConversion });
      expect(issuePaths(refused)).toEqual(['lotConversion.direction']);
    }
  });

  it('#1563 TC4 names each lot conversion refusal with its own code', () => {
    expect(Object.values(lotConversionErrors).map((refusal) => refusal.code)).toEqual([
      'lot_conversion_factor_missing',
      'lot_conversion_rounds_to_zero',
    ]);
  });

  it('#1563 TC5 refuses a lot conversion on an item not tracked by lot', () => {
    const untracked = { ...policy, lotTracked: false };
    const refused = setTrackingDimensionsSchema.safeParse({
      ...untracked,
      lotConversion: conversion,
    });

    expect(issuePaths(refused)).toEqual(['lotConversion']);
    expect(issueMessages(refused)).toEqual([trackingMessages.conversionNeedsLot]);
    expect(
      setTrackingDimensionsSchema.safeParse({ ...untracked, lotConversion: null }).success,
    ).toBe(true);
  });
});
