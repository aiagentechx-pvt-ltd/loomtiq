import { UNIT_PRICE_SCALE, money, unitPrice } from '@loomtiq/money';
import { type OnSiteVisits, onSiteVisitsSchema } from '../src/gate-visit';
import * as contractsIndex from '../src/index';
import { currencyCode, moneySchema, unitPriceSchema } from '../src/money';
import {
  amendPurchaseOrderSchema,
  cancelPurchaseOrderSchema,
  closePurchaseOrderSchema,
  confirmPurchaseOrderSchema,
  purchasingCommandErrors,
  purchasingCommandPaths,
  saveExpectedReceiptSchema,
  savePurchaseOrderSchema,
} from '../src/purchasing-commands';
import {
  declaredUnitSchema,
  expectedReceiptDetailSchema,
  expectedReceiptLineSchema,
  inboundBoardQuerySchema,
  inboundArrivalWindows,
  type InboundBoardRow,
  type InboundSummary,
  inboundBoardRowSchema,
  inboundStages,
  inboundSummarySchema,
  openOrderLinePageSchema,
  openOrderLineSchema,
  openOrderLinesQuerySchema,
  packageLabelSchema,
  packageLabelsSchema,
  packageTypeSchema,
  packageTypesSchema,
  purchaseOrderDetailSchema,
  purchaseOrderLineStatuses,
  purchaseOrderListQuerySchema,
  purchasingLimits,
  purchasingReadPaths,
} from '../src/purchasing-read';
import { inventoryCommandErrors, inventoryCommandLimits } from '../src/inventory-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const otherId = '0199b2a0-7c31-7abc-8def-000000000011';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const meters = { value: '120', unit: 'MTR' };
const price = { amount: '4.25', currency: 'EUR', unit: 'MTR' };

const orderLine = {
  lineId: null,
  itemId: id,
  variantId: null,
  orderedQuantity: meters,
  expectedDate: '2026-12-10',
};
const newOrder = {
  commandId: id,
  purchaseOrderId: null,
  expectedVersion: null,
  supplierId: id,
  orderDate: '2026-11-30',
  lines: [orderLine],
};

const lifecycle = { commandId: id, purchaseOrderId: id, expectedVersion: 3 };

const declaredUnit = {
  typeKey: 'pallet',
  label: 'P-01',
  quantity: { value: '60', unit: 'MTR' },
  attributes: [{ code: 'batch', value: 'B7', source: 'supplier' }],
};
const newExpectedReceipt = {
  commandId: id,
  expectedReceiptId: null,
  expectedVersion: null,
  supplierId: id,
  expectedArrivalDate: '2026-12-10',
  supplierDocumentRef: 'DN-100',
  vehicleRef: null,
  replaces: null,
  lines: [
    { purchaseOrderLineId: id, quantity: meters, supplierLotCode: 'L-9', units: [declaredUnit] },
  ],
};

const namedRef = { id, code: 'S1', name: 'Supplier one' };
const detail = {
  id,
  number: null,
  revision: 1,
  version: 1,
  supplier: namedRef,
  orderDate: '2026-11-30',
  status: 'draft',
  receiptProgress: 'not_received',
  lineCount: 1,
  branch: { id, code: 'B1' },
  currency: 'EUR',
  note: null,
  source: null,
  lines: [
    {
      lineId: id,
      lineNumber: 1,
      item: namedRef,
      variant: null,
      orderedQuantity: meters,
      receivedQuantity: { value: '0', unit: 'MTR' },
      openQuantity: { value: '120', unit: 'MTR' },
      expectedDate: null,
      unitPrice: price,
      status: 'open',
      note: null,
    },
  ],
  events: [],
};

function issuePaths(result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('purchase order commands', () => {
  it('PUR-T00 TC1 accepts a new draft and defaults note, source and prices to null', () => {
    const parsed = savePurchaseOrderSchema.parse(newOrder);
    expect(parsed.note).toBeNull();
    expect(parsed.source).toBeNull();
    expect(parsed.currency).toBeNull();
    expect(parsed.lines[0]?.unitPrice).toBeNull();
  });

  it.each([
    ['no lines', { lines: [] }, 'lines'],
    [
      '501 lines',
      { lines: Array.from({ length: inventoryCommandLimits.linesMax + 1 }, () => orderLine) },
      'lines',
    ],
    [
      'a zero ordered quantity',
      { lines: [{ ...orderLine, orderedQuantity: { value: '0', unit: 'MTR' } }] },
      'lines.0.orderedQuantity.value',
    ],
    [
      'a repeated lineId',
      {
        purchaseOrderId: id,
        expectedVersion: 2,
        lines: [
          { ...orderLine, lineId: id },
          { ...orderLine, lineId: id },
        ],
      },
      'lines',
    ],
    ['a new draft that carries a version', { expectedVersion: 2 }, 'expectedVersion'],
    ['a change with no version', { purchaseOrderId: id }, 'expectedVersion'],
  ])('PUR-T00 TC1 rejects %s, naming the field', (_name, change, path) => {
    const result = savePurchaseOrderSchema.safeParse({ ...newOrder, ...change });
    expect(issuePaths(result)).toContain(path);
  });

  it('PUR-T00 TC1 accepts a priced line in the order currency and ordered unit', () => {
    const result = savePurchaseOrderSchema.safeParse({
      ...newOrder,
      currency: 'EUR',
      lines: [{ ...orderLine, unitPrice: price }],
    });
    expect(result.success).toBe(true);
  });

  it('PUR-T00 TC1 rejects a line price in another currency, naming the line', () => {
    const result = savePurchaseOrderSchema.safeParse({
      ...newOrder,
      currency: 'USD',
      lines: [orderLine, { ...orderLine, unitPrice: price }],
    });
    expect(issuePaths(result)).toEqual(['lines.1.unitPrice.currency']);
  });

  it('PUR-T00 TC1 rejects a line price when the order has no currency', () => {
    const result = savePurchaseOrderSchema.safeParse({
      ...newOrder,
      lines: [{ ...orderLine, unitPrice: price }],
    });
    expect(issuePaths(result)).toEqual(['lines.0.unitPrice.currency']);
  });

  it('PUR-T00 TC1 rejects a line price per a different unit than the line is ordered in', () => {
    const result = savePurchaseOrderSchema.safeParse({
      ...newOrder,
      currency: 'EUR',
      lines: [{ ...orderLine, unitPrice: { ...price, unit: 'KGM' } }],
    });
    expect(issuePaths(result)).toEqual(['lines.0.unitPrice.unit']);
  });

  it('PUR-T00 TC1 rejects a price with seven decimal places', () => {
    const result = savePurchaseOrderSchema.safeParse({
      ...newOrder,
      currency: 'EUR',
      lines: [{ ...orderLine, unitPrice: { ...price, amount: '4.1234567' } }],
    });
    expect(issuePaths(result)).toEqual(['lines.0.unitPrice.amount']);
  });

  it('PUR-T00 TC2 needs a reason of at most 200 characters to cancel or close', () => {
    for (const schema of [cancelPurchaseOrderSchema, closePurchaseOrderSchema]) {
      expect(schema.safeParse({ ...lifecycle, reason: 'Supplier closed' }).success).toBe(true);
      expect(schema.safeParse({ ...lifecycle, reason: '   ' }).success).toBe(false);
      expect(schema.safeParse({ ...lifecycle, reason: 'x'.repeat(201) }).success).toBe(false);
    }
  });

  it('PUR-T00 TC2 needs the version to confirm', () => {
    expect(confirmPurchaseOrderSchema.safeParse(lifecycle).success).toBe(true);
    const { expectedVersion: _version, ...withoutVersion } = lifecycle;
    expect(confirmPurchaseOrderSchema.safeParse(withoutVersion).success).toBe(false);
  });

  it('PUR-T00 TC2 amends with a revision of at least 1 and accepts a cancelled line', () => {
    const amendment = {
      commandId: id,
      purchaseOrderId: id,
      expectedRevision: 1,
      reason: 'Quantity changed',
      lines: [{ ...orderLine, lineId: id, cancelled: true }],
    };
    expect(amendPurchaseOrderSchema.safeParse(amendment).success).toBe(true);
    expect(amendPurchaseOrderSchema.safeParse({ ...amendment, expectedRevision: 0 }).success).toBe(
      false,
    );
    const repeated = amendPurchaseOrderSchema.safeParse({
      ...amendment,
      lines: [
        { ...orderLine, lineId: id },
        { ...orderLine, lineId: id },
      ],
    });
    expect(issuePaths(repeated)).toContain('lines');
  });

  it('PUR-T00 TC2 checks line prices on an amendment too', () => {
    const result = amendPurchaseOrderSchema.safeParse({
      commandId: id,
      purchaseOrderId: id,
      expectedRevision: 1,
      reason: 'Price changed',
      currency: 'USD',
      lines: [{ ...orderLine, lineId: id, unitPrice: price }],
    });
    expect(issuePaths(result)).toEqual(['lines.0.unitPrice.currency']);
  });
});

describe('expected receipt commands', () => {
  it('PUR-T00 TC3 accepts a good body and a null replaces', () => {
    expect(saveExpectedReceiptSchema.safeParse(newExpectedReceipt).success).toBe(true);
    expect(
      saveExpectedReceiptSchema.safeParse({ ...newExpectedReceipt, replaces: otherId }).success,
    ).toBe(true);
  });

  it('PUR-T00 TC3 rejects a line with no purchase order line', () => {
    const [line] = newExpectedReceipt.lines;
    const { purchaseOrderLineId: _removed, ...withoutOrderLine } = line ?? {};
    const result = saveExpectedReceiptSchema.safeParse({
      ...newExpectedReceipt,
      lines: [withoutOrderLine],
    });
    expect(issuePaths(result)).toContain('lines.0.purchaseOrderLineId');
  });

  it('PUR-T00 TC3 rejects a declared unit with a measured attribute', () => {
    const measured = {
      ...declaredUnit,
      attributes: [{ code: 'batch', value: 'B7', source: 'measured' }],
    };
    const [line] = newExpectedReceipt.lines;
    const result = saveExpectedReceiptSchema.safeParse({
      ...newExpectedReceipt,
      lines: [{ ...line, units: [measured] }],
    });
    expect(result.success).toBe(false);
  });

  it('PUR-T00 TC3 rejects 501 declared units on one line', () => {
    const [line] = newExpectedReceipt.lines;
    const result = saveExpectedReceiptSchema.safeParse({
      ...newExpectedReceipt,
      lines: [{ ...line, units: Array.from({ length: 501 }, () => declaredUnit) }],
    });
    expect(issuePaths(result)).toContain('lines.0.units');
  });
});

describe('purchasing reads', () => {
  it('PUR-T00 TC4 defaults the list page size to 50 and rejects 501', () => {
    expect(purchaseOrderListQuerySchema.parse({}).pageSize).toBe(50);
    expect(purchaseOrderListQuerySchema.safeParse({ pageSize: 501 }).success).toBe(false);
  });

  it('PUR-T00 TC4 rejects an unknown status', () => {
    expect(purchaseOrderListQuerySchema.safeParse({ status: 'lost' }).success).toBe(false);
  });

  it('PUR-T00 TC4 accepts open, closed and cancelled lines only', () => {
    expect(purchaseOrderLineStatuses).toEqual(['open', 'closed', 'cancelled']);
  });

  it('PUR-T00 TC4 accepts a detail with quantities as value and unit', () => {
    expect(purchaseOrderDetailSchema.safeParse(detail).success).toBe(true);
  });

  it('PUR-T00 TC4 rejects a JavaScript number as a quantity', () => {
    const [line] = detail.lines;
    const result = purchaseOrderDetailSchema.safeParse({
      ...detail,
      lines: [{ ...line, openQuantity: 120 }],
    });
    expect(result.success).toBe(false);
  });

  const boardRow = {
    expectedReceiptId: id,
    expectedReceiptNumber: 'ER-1',
    goodsReceiptId: null,
    goodsReceiptNumber: null,
    supplier: namedRef,
    expectedArrivalDate: '2026-12-10',
    supplierDocumentRef: null,
    vehicleRef: null,
    lineCount: 2,
    declaredUnitCount: 0,
    stage: 'expected',
  };
  const listingFields = {
    purchaseOrderNumbers: ['PO-1'],
    packageCounts: [{ typeKey: 'unit_a', count: 3 }],
    receivingStartedAt: '2026-12-10T08:12:00.000Z',
    arrivedAt: '2026-12-10T07:50:00.000Z',
    confirmedAt: null,
    discrepancyCount: 0,
    isLate: false,
  };
  const nothingStillExpected = {
    stillExpectedLineCount: 0,
    stillExpectedPackageCount: 0,
    stillExpectedSince: null,
  };
  const olderRow = { ...boardRow, ...listingFields };
  const fullRow = { ...olderRow, ...nothingStillExpected };

  it('PUR-T00 TC5 needs an inbound row to name at least one document', () => {
    const neither = { ...fullRow, expectedReceiptId: null };
    expect(issuePaths(inboundBoardRowSchema.safeParse(neither))).toContain('expectedReceiptId');
    expect(inboundBoardRowSchema.safeParse(fullRow).success).toBe(true);
    expect(inboundBoardRowSchema.safeParse({ ...neither, goodsReceiptId: otherId }).success).toBe(
      true,
    );
  });

  it('#1993 TC10 reads a row without a gate stop as null, and refuses a decided stop without its time', () => {
    const letIn = {
      gateStopId: otherId,
      status: 'let_in',
      reasonCode: 'papers_missing',
      reasonLabel: 'Papers missing',
      stoppedAt: '2026-12-10T07:00:00.000Z',
      decidedAt: '2026-12-10T07:42:00.000Z',
    };
    const withStop = (gateStop: unknown) =>
      inboundBoardRowSchema.safeParse({ ...fullRow, gateStop });
    expect(inboundBoardRowSchema.parse(fullRow).gateStop).toBeNull();
    expect(withStop(letIn).success).toBe(true);
    expect(issuePaths(withStop({ ...letIn, decidedAt: null }))).toEqual(['gateStop.decidedAt']);
    expect(issuePaths(withStop({ ...letIn, status: 'parked' }))).toContain('gateStop.status');
  });

  it('PUR-T00 TC5 rejects an arrival range that is reversed', () => {
    const result = inboundBoardQuerySchema.safeParse({
      arrivalFrom: '2026-12-10',
      arrivalTo: '2026-12-01',
    });
    expect(issuePaths(result)).toContain('arrivalFrom');
  });

  it('PUR-T00 TC5 accepts each v1 stage and rejects an unknown one', () => {
    for (const stage of inboundStages) {
      expect(inboundBoardQuerySchema.safeParse({ stage }).success).toBe(true);
    }
    expect(inboundBoardQuerySchema.safeParse({ stage: 'at_gate' }).success).toBe(false);
  });

  it('#2084 TC9 lists a part-received delivery between the review and the end', () => {
    expect(inboundStages).toEqual([
      'expected',
      'unloading',
      'in_review',
      'part_received',
      'confirmed',
    ]);
  });

  it('#2084 TC10 the board can ask for part-received deliveries, alone or with others', () => {
    expect(inboundBoardQuerySchema.parse({ stage: 'part_received' }).stage).toBe('part_received');
    expect(inboundBoardQuerySchema.parse({ stages: 'in_review,part_received' }).stages).toEqual([
      'in_review',
      'part_received',
    ]);
  });

  it('#2084 TC11 a board row of an older server has nothing still expected', () => {
    expect(inboundBoardRowSchema.parse(olderRow)).toEqual({ ...fullRow, gateStop: null });
  });

  it('#2084 TC12 takes a business date, not an instant, for since when goods are still expected', () => {
    const since = (stillExpectedSince: string) =>
      issuePaths(inboundBoardRowSchema.safeParse({ ...fullRow, stillExpectedSince }));

    expect(since('2026-12-14')).toEqual([]);
    expect(since('2026-12-14T10:00:00Z')).toEqual(['stillExpectedSince']);
  });

  it('#2084 TC13 an expected receipt line can say what is declared and still expected', () => {
    const line = {
      lineId: id,
      purchaseOrder: { id, number: 'PO-1' },
      purchaseOrderLineId: id,
      item: namedRef,
      variant: null,
      quantity: meters,
      supplierLotCode: null,
      units: [],
    };
    const progress = { declared: meters, stillExpected: { value: '4', unit: 'MTR' } };

    expect(expectedReceiptLineSchema.parse({ ...line, progress }).progress).toEqual(progress);
    const withClosed = { ...progress, closed: { value: '3', unit: 'MTR' } };
    expect(expectedReceiptLineSchema.parse({ ...line, progress: withClosed }).progress).toEqual(
      withClosed,
    );
    expect(expectedReceiptLineSchema.parse(line).progress).toBeNull();
  });

  it('PUR-T00c TC1 accepts one to all stages and refuses an empty, a repeated or an unknown one', () => {
    expect(inboundBoardQuerySchema.safeParse({ stages: ['expected'] }).success).toBe(true);
    expect(inboundBoardQuerySchema.safeParse({ stages: [...inboundStages] }).success).toBe(true);
    expect(inboundBoardQuerySchema.safeParse({ stages: [] }).success).toBe(false);
    expect(inboundBoardQuerySchema.safeParse({ stages: ['expected', 'expected'] }).success).toBe(
      false,
    );
    expect(inboundBoardQuerySchema.safeParse({ stages: ['at_gate'] }).success).toBe(false);
  });

  it('PUR-T00c TC1 reads stages from a comma-separated query string as well as an array', () => {
    expect(inboundBoardQuerySchema.parse({ stages: 'unloading' }).stages).toEqual(['unloading']);
    expect(inboundBoardQuerySchema.parse({ stages: 'expected,unloading' }).stages).toEqual([
      'expected',
      'unloading',
    ]);
    expect(inboundBoardQuerySchema.parse({ stages: ' expected , unloading,' }).stages).toEqual([
      'expected',
      'unloading',
    ]);
    expect(inboundBoardQuerySchema.parse({ stages: ['unloading'] }).stages).toEqual(['unloading']);
    expect(inboundBoardQuerySchema.safeParse({ stages: 'expected,expected' }).success).toBe(false);
    expect(inboundBoardQuerySchema.safeParse({ stages: 'at_gate' }).success).toBe(false);
    expect(inboundBoardQuerySchema.safeParse({ stages: '' }).success).toBe(false);
  });

  it('PUR-T00c TC2 refuses stage and stages together, naming stages', () => {
    const result = inboundBoardQuerySchema.safeParse({ stage: 'expected', stages: ['unloading'] });
    expect(issuePaths(result)).toContain('stages');
  });

  it('PUR-T00c TC3 accepts each arrival window and refuses it beside dates', () => {
    expect(inboundArrivalWindows).toEqual(['overdue', 'today', 'next_7_days']);
    for (const arrivalWindow of inboundArrivalWindows) {
      expect(inboundBoardQuerySchema.safeParse({ arrivalWindow }).success).toBe(true);
    }
    expect(inboundBoardQuerySchema.safeParse({ arrivalWindow: 'tomorrow' }).success).toBe(false);
    for (const dates of [{ arrivalFrom: '2026-12-01' }, { arrivalTo: '2026-12-01' }]) {
      const result = inboundBoardQuerySchema.safeParse({ arrivalWindow: 'today', ...dates });
      expect(issuePaths(result)).toContain('arrivalWindow');
    }
    const reversed = inboundBoardQuerySchema.safeParse({
      arrivalFrom: '2026-12-10',
      arrivalTo: '2026-12-01',
    });
    expect(issuePaths(reversed)).toContain('arrivalFrom');
  });

  it('PUR-T00c TC4 trims the search and refuses an empty, blank or too long one', () => {
    const trimmed = inboundBoardQuerySchema.parse({ search: '  ER-1  ' });
    expect(trimmed.search).toBe('ER-1');
    expect(inboundBoardQuerySchema.safeParse({ search: '' }).success).toBe(false);
    expect(inboundBoardQuerySchema.safeParse({ search: '   ' }).success).toBe(false);
    const longest = 'a'.repeat(purchasingLimits.searchLengthMax);
    expect(inboundBoardQuerySchema.safeParse({ search: longest }).success).toBe(true);
    expect(inboundBoardQuerySchema.safeParse({ search: `${longest}a` }).success).toBe(false);
  });

  it('PUR-T00c TC5 parses a row with its order numbers, package counts, receiving start and lateness, and refuses a row without them', () => {
    expect(inboundBoardRowSchema.safeParse(fullRow).success).toBe(true);
    expect(inboundBoardRowSchema.safeParse(boardRow).success).toBe(false);
  });

  it('PUR-T00c TC6 checks package counts, the receiving start and the arrival date', () => {
    const withCounts = (packageCounts: unknown) => ({ ...fullRow, packageCounts });
    expect(inboundBoardRowSchema.safeParse(withCounts([])).success).toBe(true);
    expect(
      inboundBoardRowSchema.safeParse(withCounts([{ typeKey: 'unit_a', count: -1 }])).success,
    ).toBe(false);
    expect(
      inboundBoardRowSchema.safeParse(withCounts([{ typeKey: 'unit_a', count: 1.5 }])).success,
    ).toBe(false);
    expect(inboundBoardRowSchema.safeParse(withCounts([{ count: 1 }])).success).toBe(false);
    expect(
      inboundBoardRowSchema.safeParse({ ...fullRow, receivingStartedAt: '2026-12-10' }).success,
    ).toBe(false);
    expect(inboundBoardRowSchema.safeParse({ ...fullRow, receivingStartedAt: null }).success).toBe(
      true,
    );
    expect(
      inboundBoardRowSchema.safeParse({
        ...fullRow,
        expectedArrivalDate: '2026-12-10T08:12:00.000Z',
      }).success,
    ).toBe(false);
  });

  it('PUR-T00c TC7 still needs a row to name a document', () => {
    const neither = { ...fullRow, expectedReceiptId: null, goodsReceiptId: null };
    expect(issuePaths(inboundBoardRowSchema.safeParse(neither))).toContain('expectedReceiptId');
  });

  const summary = {
    businessDate: '2026-12-10',
    expectedToday: 14,
    overdue: 2,
    unloading: 3,
    openGoodsReceipts: 5,
    openWithDiscrepancies: 1,
    unloadingAverageMinutes: 42,
    activeTotal: 20,
    nextSevenDaysTotal: 9,
  };
  const newSummaryFields = [
    'openGoodsReceipts',
    'openWithDiscrepancies',
    'unloadingAverageMinutes',
    'activeTotal',
    'nextSevenDaysTotal',
  ] as const;

  it('PUR-T00c TC8 parses a summary and refuses a bad count or date', () => {
    expect(inboundSummarySchema.safeParse(summary).success).toBe(true);
    for (const field of ['expectedToday', 'overdue', 'unloading'] as const) {
      for (const bad of [-1, 1.5, '3']) {
        expect(inboundSummarySchema.safeParse({ ...summary, [field]: bad }).success).toBe(false);
      }
      const { [field]: _left, ...missing } = summary;
      expect(inboundSummarySchema.safeParse(missing).success).toBe(false);
    }
    expect(
      inboundSummarySchema.safeParse({ ...summary, businessDate: '2026-12-10T00:00:00.000Z' })
        .success,
    ).toBe(false);
  });

  it('#741 TC1 refuses a row missing arrivedAt, confirmedAt or discrepancyCount', () => {
    for (const field of ['arrivedAt', 'confirmedAt', 'discrepancyCount'] as const) {
      const { [field]: _left, ...missing } = fullRow;
      expect(issuePaths(inboundBoardRowSchema.safeParse(missing)), field).toContain(field);
    }
  });

  it('#741 TC2 refuses a bad instant or a negative or fractional count and accepts null', () => {
    for (const field of ['arrivedAt', 'confirmedAt'] as const) {
      expect(inboundBoardRowSchema.safeParse({ ...fullRow, [field]: null }).success).toBe(true);
      expect(
        inboundBoardRowSchema.safeParse({ ...fullRow, [field]: '2026-12-10T07:50:00.000Z' })
          .success,
      ).toBe(true);
      for (const bad of [
        '2026-12-10',
        'yesterday',
        5,
        '2026-12-10T07:50:00+05:30',
        '2026-12-10T07:50:00',
      ]) {
        expect(inboundBoardRowSchema.safeParse({ ...fullRow, [field]: bad }).success, field).toBe(
          false,
        );
      }
    }
    for (const bad of [-1, 1.5, '2', null]) {
      expect(inboundBoardRowSchema.safeParse({ ...fullRow, discrepancyCount: bad }).success).toBe(
        false,
      );
    }
    expect(inboundBoardRowSchema.safeParse({ ...fullRow, discrepancyCount: 3 }).success).toBe(true);
  });

  it('#741 TC3 needs each new summary field and lets the unloading average be null', () => {
    for (const field of newSummaryFields) {
      const { [field]: _left, ...missing } = summary;
      expect(inboundSummarySchema.safeParse(missing).success, field).toBe(false);
      for (const bad of [-1, 1.5, '3']) {
        expect(inboundSummarySchema.safeParse({ ...summary, [field]: bad }).success, field).toBe(
          false,
        );
      }
    }
    expect(
      inboundSummarySchema.safeParse({ ...summary, unloadingAverageMinutes: null }).success,
    ).toBe(true);
    expect(inboundSummarySchema.safeParse({ ...summary, activeTotal: null }).success).toBe(false);
  });

  it('#1270 TC4 reads a board row with and without the start of its review', () => {
    const expected = { ...fullRow, reviewStartedAt: null };
    const inReview = {
      ...fullRow,
      stage: 'in_review',
      reviewStartedAt: '2026-12-10T09:30:00.000Z',
    };
    expect(inboundBoardRowSchema.parse(fullRow)).toEqual({ ...fullRow, gateStop: null });
    expect(inboundBoardRowSchema.parse(expected)).toEqual({ ...expected, gateStop: null });
    expect(inboundBoardRowSchema.parse(inReview)).toEqual({ ...inReview, gateStop: null });
  });

  it('#741 TC5 types a row and a summary with the new fields', () => {
    const row: InboundBoardRow = inboundBoardRowSchema.parse(fullRow);
    const parsed: InboundSummary = inboundSummarySchema.parse(summary);
    const onSite: OnSiteVisits = onSiteVisitsSchema.parse({
      rows: [],
      nextPageToken: null,
      total: 4,
    });
    const arrivedAt: string | null = row.arrivedAt;
    const confirmedAt: string | null = row.confirmedAt;
    const discrepancyCount: number = row.discrepancyCount;
    const openGoodsReceipts: number = parsed.openGoodsReceipts;
    const openWithDiscrepancies: number = parsed.openWithDiscrepancies;
    const average: number | null = parsed.unloadingAverageMinutes;
    const activeTotal: number = parsed.activeTotal;
    const nextSevenDaysTotal: number = parsed.nextSevenDaysTotal;
    const onSiteTotal: number = onSite.total;
    expect([arrivedAt, confirmedAt, discrepancyCount]).toEqual([
      '2026-12-10T07:50:00.000Z',
      null,
      0,
    ]);
    expect([openGoodsReceipts, openWithDiscrepancies, average]).toEqual([5, 1, 42]);
    expect([activeTotal, nextSevenDaysTotal, onSiteTotal]).toEqual([20, 9, 4]);
  });

  it('PUR-T00c TC9 names the summary path and exports the new names from the index', () => {
    expect(purchasingReadPaths.inboundSummary).toBe('/v1/purchasing/inbound-board/summary');
    expect(contractsIndex.inboundSummarySchema).toBe(inboundSummarySchema);
    expect(contractsIndex.inboundArrivalWindows).toBe(inboundArrivalWindows);
  });

  it('PUR-T00 TC4 parses an expected receipt detail', () => {
    const result = expectedReceiptDetailSchema.safeParse({
      id,
      number: null,
      version: 1,
      status: 'draft',
      submittedBy: 'buyer',
      supplier: namedRef,
      expectedArrivalDate: '2026-12-10',
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      openGoodsReceiptId: null,
      vehicleOnSite: false,
      gatePassIssued: false,
      lines: [],
    });
    expect(result.success).toBe(true);
  });

  it('#1555 TC1 an expected receipt line that does not say so is not tracked by lot', () => {
    const line = {
      lineId: id,
      purchaseOrder: { id, number: 'PO-1' },
      purchaseOrderLineId: id,
      item: namedRef,
      variant: null,
      quantity: meters,
      supplierLotCode: null,
      units: [],
    };

    expect(expectedReceiptLineSchema.parse(line).trackedByLot).toBe(false);
    expect(expectedReceiptLineSchema.parse({ ...line, trackedByLot: true }).trackedByLot).toBe(
      true,
    );
  });

  it('#207 TC1 accepts a uuid or null for the open goods receipt and refuses a missing field', () => {
    const detail = {
      id,
      number: null,
      version: 1,
      status: 'draft',
      submittedBy: 'buyer',
      supplier: namedRef,
      expectedArrivalDate: '2026-12-10',
      supplierDocumentRef: null,
      vehicleRef: null,
      replaces: null,
      vehicleOnSite: false,
      gatePassIssued: false,
      lines: [],
    };
    expect(
      expectedReceiptDetailSchema.safeParse({ ...detail, openGoodsReceiptId: otherId }).success,
    ).toBe(true);
    expect(
      expectedReceiptDetailSchema.safeParse({ ...detail, openGoodsReceiptId: null }).success,
    ).toBe(true);
    expect(expectedReceiptDetailSchema.safeParse(detail).success).toBe(false);
  });

  it('#207 TC2 names the draft already open error with its message', () => {
    expect(contractsIndex.purchasingCommandErrors.draftAlreadyOpen.message).toBe(
      'This delivery is already being received. Reload to continue it.',
    );
  });
});

describe('PUR-T00d command paths and open order lines', () => {
  const openLine = {
    purchaseOrder: { id, number: 'PO-1' },
    purchaseOrderLineId: otherId,
    lineNumber: 1,
    item: namedRef,
    openQuantity: meters,
    declaredOnOtherExpectedReceipts: { value: '0', unit: 'MTR' },
    unitDecimals: 3,
    expectedDate: null,
  };

  it('PUR-T00d TC1 names the five new paths after their body id and keeps the goods receipt paths', () => {
    const {
      purchaseOrder,
      confirmPurchaseOrder,
      expectedReceipt,
      submitExpectedReceipt,
      voidExpectedReceipt,
    } = purchasingCommandPaths;
    expect(purchaseOrder).toBe('/v1/purchasing/purchase-orders');
    expect(confirmPurchaseOrder).toBe('/v1/purchasing/purchase-orders/{purchaseOrderId}/confirm');
    expect(expectedReceipt).toBe('/v1/purchasing/expected-receipts');
    expect(submitExpectedReceipt).toBe(
      '/v1/purchasing/expected-receipts/{expectedReceiptId}/submit',
    );
    expect(voidExpectedReceipt).toBe('/v1/purchasing/expected-receipts/{expectedReceiptId}/void');
    expect(purchasingCommandPaths.goodsReceiptDraft).toBe('/v1/purchasing/goods-receipts');
    expect(purchasingCommandPaths.confirmGoodsReceipt).toBe(
      '/v1/purchasing/goods-receipts/{goodsReceiptId}/confirm',
    );
    expect(purchasingCommandPaths.discardGoodsReceiptDraft).toBe(
      '/v1/purchasing/goods-receipts/{goodsReceiptId}/discard',
    );
    expect(purchasingReadPaths.openOrderSuppliers).toBe(
      '/v1/purchasing/open-order-lines/suppliers',
    );
    expect(purchasingReadPaths.openOrderLines).toBe('/v1/purchasing/open-order-lines');
  });

  it('PUR-T00d TC2 refuses a save that names one order line twice and accepts two different lines', () => {
    const [line] = newExpectedReceipt.lines;
    const twice = saveExpectedReceiptSchema.safeParse({
      ...newExpectedReceipt,
      lines: [line, line],
    });
    expect(issuePaths(twice)).toContain('lines');
    expect(twice.error?.issues.map((issue) => issue.message)).toContain('A line appears twice.');
    expect(
      saveExpectedReceiptSchema.safeParse({
        ...newExpectedReceipt,
        lines: [line, { ...line, purchaseOrderLineId: otherId, units: [] }],
      }).success,
    ).toBe(true);
  });

  it('PUR-T00d TC3 reads unit decimals from 0 to 6 and refuses anything else', () => {
    for (const good of [0, 6]) {
      expect(openOrderLineSchema.safeParse({ ...openLine, unitDecimals: good }).success).toBe(true);
    }
    for (const bad of [7, -1, 1.5]) {
      expect(openOrderLineSchema.safeParse({ ...openLine, unitDecimals: bad }).success).toBe(false);
    }
    const { unitDecimals: _left, ...missing } = openLine;
    expect(openOrderLineSchema.safeParse(missing).success).toBe(false);
  });

  it('PUR-T00d TC3 refuses a JavaScript number as an open or declared quantity, and nothing open', () => {
    expect(
      openOrderLineSchema.safeParse({ ...openLine, openQuantity: { value: '0', unit: 'MTR' } })
        .success,
    ).toBe(false);
    expect(
      openOrderLineSchema.safeParse({ ...openLine, openQuantity: { value: 120, unit: 'MTR' } })
        .success,
    ).toBe(false);
    expect(
      openOrderLineSchema.safeParse({
        ...openLine,
        declaredOnOtherExpectedReceipts: { value: 5, unit: 'MTR' },
      }).success,
    ).toBe(false);
    expect(
      openOrderLinePageSchema.safeParse({ rows: [openLine], nextPageToken: null }).success,
    ).toBe(true);
  });

  it('PUR-T00d TC4 needs a UUID supplier and bounds the page size like the other queries', () => {
    expect(openOrderLinesQuerySchema.safeParse({ supplierId: id, pageSize: 50 }).success).toBe(
      true,
    );
    expect(openOrderLinesQuerySchema.safeParse({ pageSize: 50 }).success).toBe(false);
    expect(openOrderLinesQuerySchema.safeParse({ supplierId: 'S1', pageSize: 50 }).success).toBe(
      false,
    );
    expect(openOrderLinesQuerySchema.safeParse({ supplierId: id, pageSize: 0 }).success).toBe(
      false,
    );
  });

  it('PUR-T00d TC5 gives every refusal a lowercase code and a sentence, including the five new ones', () => {
    const errors = Object.values(purchasingCommandErrors);
    for (const error of errors) {
      expect(error.code).toMatch(/^[a-z]+(_[a-z]+)*$/);
      expect(error.message).toMatch(/^[A-Z].*\.$/);
    }
    const codes = errors.map((error) => error.code);
    expect(codes).toEqual(
      expect.arrayContaining([
        'too_many_decimals',
        'unit_unknown',
        'expected_receipt_in_use',
        'declared_beyond_tolerance',
        'supplier_document_in_use',
      ]),
    );
  });
});

describe('PUR-T00f declared packages', () => {
  const kilos = { value: '12.5', unit: 'KGM' };
  const fullPackage = {
    ...declaredUnit,
    lotCode: 'L-9',
    netWeight: kilos,
    grossWeight: { value: '13', unit: 'KGM' },
  };
  const withUnits = (units: unknown[]) => {
    const [line] = newExpectedReceipt.lines;
    return { ...newExpectedReceipt, lines: [{ ...line, units }] };
  };

  it('PUR-T00f TC1 reads a full package', () => {
    expect(declaredUnitSchema.safeParse(fullPackage).success).toBe(true);
  });

  it('PUR-T00f TC1 reads a package without lot or weights as nulls', () => {
    const bare = declaredUnitSchema.parse(declaredUnit);
    expect(bare.lotCode).toBeNull();
    expect(bare.netWeight).toBeNull();
    expect(bare.grossWeight).toBeNull();
  });

  it('PUR-T00f TC1 refuses a package with no number, type or quantity', () => {
    for (const field of ['label', 'typeKey', 'quantity'] as const) {
      const { [field]: _left, ...missing } = declaredUnit;
      expect(issuePaths(declaredUnitSchema.safeParse(missing))).toContain(field);
    }
  });

  it('PUR-T00f TC2 refuses net and gross weight in different units, naming the gross unit', () => {
    const result = declaredUnitSchema.safeParse({
      ...fullPackage,
      grossWeight: { value: '13', unit: 'LBR' },
    });
    expect(issuePaths(result)).toEqual(['grossWeight.unit']);
    expect(result.error?.issues[0]?.message).toBe(
      'Give the net and gross weight in the same unit.',
    );
  });

  it('PUR-T00f TC2 accepts a gross weight with no net weight', () => {
    expect(declaredUnitSchema.safeParse({ ...fullPackage, netWeight: null }).success).toBe(true);
  });

  it('PUR-T00f TC2 refuses a measured attribute', () => {
    const measured = {
      ...fullPackage,
      attributes: [{ code: 'batch', value: 'B7', source: 'measured' }],
    };
    expect(declaredUnitSchema.safeParse(measured).success).toBe(false);
  });

  it('PUR-T00f TC2 refuses a thirty-first attribute and accepts thirty', () => {
    const limit = purchasingLimits.packageAttributesMax;
    const attributesOf = (count: number) =>
      Array.from({ length: count }, (_value, index) => ({
        code: `attr_${index}`,
        value: 'x',
        source: 'supplier',
      }));
    expect(
      declaredUnitSchema.safeParse({ ...fullPackage, attributes: attributesOf(limit) }).success,
    ).toBe(true);
    const beyond = declaredUnitSchema.safeParse({
      ...fullPackage,
      attributes: attributesOf(limit + 1),
    });
    expect(issuePaths(beyond)).toContain('attributes');
  });

  it('PUR-T00f TC2 refuses the same attribute twice on one package', () => {
    const attribute = { code: 'attr_a', value: 'x', source: 'supplier' };
    const result = declaredUnitSchema.safeParse({
      ...fullPackage,
      attributes: [attribute, attribute],
    });
    expect(issuePaths(result)).toEqual(['attributes']);
  });

  it('PUR-T00f TC3 refuses a package number used twice on one line, naming the repeat', () => {
    const result = saveExpectedReceiptSchema.safeParse(withUnits([declaredUnit, declaredUnit]));
    expect(issuePaths(result)).toEqual(['lines.0.units.1.label']);
    expect(result.error?.issues[0]?.message).toBe('A package number appears twice.');
  });

  it('PUR-T00f TC3 refuses a package number used on two lines, naming the repeat', () => {
    const [line] = newExpectedReceipt.lines;
    const result = saveExpectedReceiptSchema.safeParse({
      ...newExpectedReceipt,
      lines: [line, { ...line, purchaseOrderLineId: otherId }],
    });
    expect(issuePaths(result)).toEqual(['lines.1.units.0.label']);
  });

  /** Full lines, then one with the rest, all with their own package numbers. */
  function receiptOf(packageCount: number) {
    const [line] = newExpectedReceipt.lines;
    const perLine = purchasingLimits.declaredUnitsPerLineMax;
    const units = Array.from({ length: packageCount }, (_, index) => ({
      ...declaredUnit,
      label: `P-${index}`,
    }));
    return {
      ...newExpectedReceipt,
      lines: Array.from({ length: Math.ceil(packageCount / perLine) }, (_, index) => ({
        ...line,
        purchaseOrderLineId: `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
        units: units.slice(index * perLine, (index + 1) * perLine),
      })),
    };
  }

  it('#1189 TC1 refuses a receipt of more packages than its labels can list, naming the limit', () => {
    const limit = purchasingLimits.labelsPerReceiptMax;
    expect(saveExpectedReceiptSchema.safeParse(receiptOf(limit)).success).toBe(true);

    const beyond = saveExpectedReceiptSchema.safeParse(receiptOf(limit + 1));

    expect(issuePaths(beyond)).toEqual(['lines']);
    expect(beyond.error?.issues[0]?.message).toBe(
      'A receipt declares at most 2000 packages. Split it into smaller receipts.',
    );
  });

  it('#1189 TC1 names the limit of one line when a line declares too many packages', () => {
    const units = Array.from(
      { length: purchasingLimits.declaredUnitsPerLineMax + 1 },
      (_, index) => ({
        ...declaredUnit,
        label: `P-${index}`,
      }),
    );

    const result = saveExpectedReceiptSchema.safeParse(withUnits(units));

    expect(issuePaths(result)).toEqual(['lines.0.units']);
    expect(result.error?.issues[0]?.message).toBe(
      'An order line declares at most 500 packages in one receipt.',
    );
  });

  it('PUR-T00f TC3 accepts distinct package numbers', () => {
    const distinct = withUnits([declaredUnit, { ...declaredUnit, label: 'P-02' }]);
    expect(saveExpectedReceiptSchema.safeParse(distinct).success).toBe(true);
  });

  const decimalAttribute = {
    code: 'attr_a',
    label: 'Attribute A',
    valueType: 'decimal',
    unit: 'MTR',
    unitDecimals: 2,
    required: true,
    allowedValues: null,
  };
  const enumeratedAttribute = {
    ...decimalAttribute,
    valueType: 'enumerated',
    unit: null,
    unitDecimals: null,
  };
  const textAttribute = { ...enumeratedAttribute, valueType: 'text' };
  const allowedValues = [{ value: 'v1', label: 'One' }];
  const packageType = { typeKey: 'type_box', label: 'Box', attributes: [decimalAttribute] };

  it('#855 TC1 reads a package type with and without the types it may hold', () => {
    expect(packageTypeSchema.safeParse(packageType).success).toBe(true);
    expect(
      packageTypeSchema.parse({ ...packageType, mayContain: ['type_bag'] }).mayContain,
    ).toEqual(['type_bag']);
  });

  it('PUR-T00f TC4 reads package types with each attribute value type, unit and requirement', () => {
    const attributes = [decimalAttribute, { ...enumeratedAttribute, allowedValues }];
    expect(packageTypesSchema.safeParse({ rows: [{ ...packageType, attributes }] }).success).toBe(
      true,
    );
    expect(purchasingReadPaths.packageTypes).toBe('/v1/purchasing/package-types');
  });

  it('PUR-T00f TC4 refuses an unknown attribute value type', () => {
    const unknown = { ...packageType, attributes: [{ ...decimalAttribute, valueType: 'colour' }] };
    expect(packageTypeSchema.safeParse(unknown).success).toBe(false);
  });

  it('PUR-T00f TC4 refuses an enumerated attribute without allowed values', () => {
    for (const empty of [null, []]) {
      const attributes = [{ ...enumeratedAttribute, allowedValues: empty }];
      const result = packageTypeSchema.safeParse({ ...packageType, attributes });
      expect(issuePaths(result)).toContain('attributes.0.allowedValues');
    }
  });

  it('PUR-T00f TC4 refuses a decimal attribute without a unit or decimals', () => {
    for (const change of [{ unit: null }, { unitDecimals: null }]) {
      const attributes = [{ ...decimalAttribute, ...change }];
      const result = packageTypeSchema.safeParse({ ...packageType, attributes });
      expect(issuePaths(result)).toContain('attributes.0.unit');
    }
  });

  it('PUR-T00f TC4 refuses a text attribute with a unit', () => {
    const attributes = [{ ...textAttribute, unit: 'MTR' }];
    const result = packageTypeSchema.safeParse({ ...packageType, attributes });
    expect(issuePaths(result)).toContain('attributes.0.unit');
  });

  it('PUR-T00f TC4 refuses a text attribute with allowed values', () => {
    const attributes = [{ ...textAttribute, allowedValues }];
    const result = packageTypeSchema.safeParse({ ...packageType, attributes });
    expect(issuePaths(result)).toContain('attributes.0.allowedValues');
    expect(
      packageTypeSchema.safeParse({ ...packageType, attributes: [textAttribute] }).success,
    ).toBe(true);
  });

  it('PUR-T00f TC5 gives each new package refusal a sentence', () => {
    const added = [
      purchasingCommandErrors.packagesDoNotAddUp,
      purchasingCommandErrors.packageTypeUnknown,
      purchasingCommandErrors.packageAttributeInvalid,
      purchasingCommandErrors.packageAttributeMissing,
      purchasingCommandErrors.grossBelowNet,
    ];
    for (const error of added) {
      expect(error.message).toMatch(/^[A-Z].*\.$/);
    }
  });
});

describe('purchasing error codes', () => {
  const codes = Object.values(purchasingCommandErrors).map((error) => error.code);

  it('PUR-T00 TC6 has unique codes of lowercase words with underscores', () => {
    expect(new Set(codes).size).toBe(codes.length);
    for (const errorCode of codes) {
      expect(errorCode).toMatch(/^[a-z]+(_[a-z]+)*$/);
    }
  });

  it('#2084 TC8 names a quantity kept open beyond the shortage and a delivery with nothing left', () => {
    expect(purchasingCommandErrors.keepOpenBeyondShortage).toEqual({
      code: 'keep_open_beyond_shortage',
      message: 'More is kept open than is missing on this line.',
    });
    expect(purchasingCommandErrors.nothingStillExpected).toEqual({
      code: 'nothing_still_expected',
      message: 'Nothing is still expected on this expected receipt.',
    });
  });

  it('PUR-T00 TC6 reuses the idempotency conflict inventory exports', () => {
    expect(purchasingCommandErrors.idempotencyConflict).toBe(
      inventoryCommandErrors.idempotencyConflict,
    );
  });

  it('PUR-T00 TC6 a version 4 command id is refused', () => {
    expect(
      confirmPurchaseOrderSchema.safeParse({ ...lifecycle, commandId: versionFourId }).success,
    ).toBe(false);
  });
});

describe('#70 package labels of an expected receipt', () => {
  const packageLabel = {
    id: '0199b2a0-7c31-7abc-8def-0b0000000001',
    packageCode: 'PKG-0001',
    label: 'P-01',
    number: 1,
    total: 1,
    lotCode: 'L-9',
    item: namedRef,
    quantity: meters,
  };
  const packageLabels = {
    expectedReceiptNumber: 'ER-1',
    supplier: namedRef,
    labels: [packageLabel],
  };

  it('#70 TC1 parses a good body and refuses a missing code, a number of 0 or a fractional total', () => {
    expect(packageLabelsSchema.safeParse(packageLabels).success).toBe(true);
    expect(
      packageLabelsSchema.safeParse({ ...packageLabels, expectedReceiptNumber: null }).success,
    ).toBe(true);
    expect(packageLabelSchema.safeParse({ ...packageLabel, lotCode: null }).success).toBe(true);

    const { packageCode: _code, ...missingCode } = packageLabel;
    expect(issuePaths(packageLabelSchema.safeParse(missingCode))).toContain('packageCode');
    expect(packageLabelSchema.safeParse({ ...packageLabel, packageCode: '' }).success).toBe(false);
    expect(packageLabelSchema.safeParse({ ...packageLabel, number: 0 }).success).toBe(false);
    expect(packageLabelSchema.safeParse({ ...packageLabel, total: 1.5 }).success).toBe(false);
  });

  it('#70 TC2 refuses more labels than the limit', () => {
    const limit = purchasingLimits.labelsPerReceiptMax;
    expect(limit).toBe(2000);
    const atLimit = {
      ...packageLabels,
      labels: Array.from({ length: limit }, (_value, index) => ({
        ...packageLabel,
        id: `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
        packageCode: `PKG-${index}`,
        label: `P-${index}`,
        number: index + 1,
        total: limit,
      })),
    };
    expect(packageLabelsSchema.safeParse(atLimit).success).toBe(true);
    const beyond = packageLabelsSchema.safeParse({
      ...atLimit,
      labels: [
        ...atLimit.labels,
        {
          ...packageLabel,
          id: '0199b2a0-7c31-7abc-8def-0b0000009999',
          packageCode: 'PKG-extra',
          label: 'P-extra',
        },
      ],
    });
    expect(issuePaths(beyond)).toContain('labels');
  });

  it('#70 TC3 names the package labels path and exports the new names from the index', () => {
    expect(purchasingReadPaths.packageLabels).toBe(
      '/v1/purchasing/expected-receipts/{expectedReceiptId}/package-labels',
    );
    expect(contractsIndex.packageLabelSchema).toBe(packageLabelSchema);
    expect(contractsIndex.packageLabelsSchema).toBe(packageLabelsSchema);
  });
});

describe('money shapes agree with the platform', () => {
  it('PUR-T00 TC8 accepts the amounts the platform accepts and rejects the ones it refuses', () => {
    const amounts = [
      '0',
      '4.25',
      '112.500000',
      '1.1234567',
      '99999999999999.999999',
      '123456789012345',
    ];
    for (const amount of amounts) {
      const accepted = unitPriceSchema.safeParse({ amount, currency: 'EUR', unit: 'MTR' }).success;
      const platformAccepts = (() => {
        try {
          unitPrice(amount, 'EUR', 'MTR');
          return true;
        } catch {
          return false;
        }
      })();
      expect(accepted, amount).toBe(platformAccepts);
    }
  });

  it('PUR-T00 TC8 uses the platform scale of 6 decimals', () => {
    expect(UNIT_PRICE_SCALE).toBe(6);
  });

  it('PUR-T00 TC8 takes three capital letters as a currency', () => {
    expect(currencyCode.safeParse('EUR').success).toBe(true);
    expect(currencyCode.safeParse('eur').success).toBe(false);
    expect(currencyCode.safeParse('EURO').success).toBe(false);
  });
});

describe('#113 money amount agrees with the platform', () => {
  it('#113 TC2 passes 600.00 for BDT while the platform refuses 600.001', () => {
    expect(moneySchema.safeParse({ amount: '600.00', currency: 'BDT' }).success).toBe(true);
    expect(() => money('600.00', 'BDT')).not.toThrow();
    expect(() => money('600.001', 'BDT')).toThrow();
  });
});
