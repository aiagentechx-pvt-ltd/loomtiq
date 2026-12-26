import {
  confirmGoodsReceiptSchema,
  discardGoodsReceiptDraftSchema,
  overReceiptDetailSchema,
  purchasingCommandErrors,
  purchasingCommandPaths,
  saveGoodsReceiptDraftSchema,
} from '../src/purchasing-commands';
import { goodsReceiptConfirmedEventSchema, purchasingEventNames } from '../src/purchasing-events';
import * as contracts from '../src';
import {
  discrepancyDecisions,
  discrepancyDispositions,
  goodsReceiptDetailSchema,
  goodsReceiptResultSchema,
  keepOpenDisposition,
} from '../src/purchasing-goods-receipt-read';
import { purchasingMessages } from '../src/purchasing-read';
import { recordUnloadingSchema } from '../src/purchasing-unloading-commands';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const meters = { value: '120', unit: 'MTR' };

const receivedUnit = {
  code: null,
  typeKey: 'pallet',
  quantity: { value: '60', unit: 'MTR' },
  attributes: [{ code: 'weight', value: '12.5', source: 'measured' }],
  matchesDeclaredUnitId: null,
};
const discrepancy = {
  kind: 'short',
  quantity: { value: '5', unit: 'MTR' },
  reasonCode: 'short_delivery',
  disposition: 'accept',
  note: null,
  photoFileIds: [],
};
const receiptLine = {
  lineId: null,
  purchaseOrderLineId: id,
  countedQuantity: meters,
  toLocationId: id,
  lot: { code: 'L-9', attributes: [] },
  units: [receivedUnit],
  discrepancies: [discrepancy],
};
const draft = {
  commandId: id,
  supplierId: id,
  expectedReceiptId: null,
  deliveryNoteRef: 'DN-100',
  vehicleRef: null,
  goodsReceiptId: null,
  expectedVersion: null,
  lines: [receiptLine],
};
const lifecycle = {
  commandId: id,
  businessDate: '2026-11-30',
  goodsReceiptId: id,
  expectedVersion: 2,
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('goods receipt draft', () => {
  it('#20 TC4 saves without a business date and strips one that is sent', () => {
    expect(saveGoodsReceiptDraftSchema.parse(draft)).not.toHaveProperty('businessDate');
    expect(
      saveGoodsReceiptDraftSchema.parse({ ...draft, businessDate: '2026-11-30' }),
    ).not.toHaveProperty('businessDate');
  });

  it('PUR-T00b TC1 accepts a good draft and a counted quantity of zero', () => {
    expect(saveGoodsReceiptDraftSchema.safeParse(draft).success).toBe(true);
    const zero = {
      ...receiptLine,
      countedQuantity: { value: '0', unit: 'MTR' },
      discrepancies: [],
    };
    expect(saveGoodsReceiptDraftSchema.safeParse({ ...draft, lines: [zero] }).success).toBe(true);
  });

  it.each([
    [
      'no destination',
      { lines: [{ ...receiptLine, toLocationId: undefined }] },
      'lines.0.toLocationId',
    ],
    [
      'a received unit with a supplier attribute',
      {
        lines: [
          {
            ...receiptLine,
            units: [
              { ...receivedUnit, attributes: [{ code: 'w', value: '1', source: 'supplier' }] },
            ],
          },
        ],
      },
      'lines.0.units.0.attributes.0',
    ],
    [
      '21 discrepancies on one line',
      { lines: [{ ...receiptLine, discrepancies: Array.from({ length: 21 }, () => discrepancy) }] },
      'lines.0.discrepancies',
    ],
    ['no lines', { lines: [] }, 'lines'],
    ['a new draft that carries a version', { expectedVersion: 2 }, 'expectedVersion'],
    ['a change with no version', { goodsReceiptId: id }, 'expectedVersion'],
    [
      'a repeated lineId',
      {
        goodsReceiptId: id,
        expectedVersion: 2,
        lines: [
          { ...receiptLine, lineId: id },
          { ...receiptLine, lineId: id },
        ],
      },
      'lines',
    ],
  ])('PUR-T00b TC1 and TC2 reject %s', (_name, change, path) => {
    const result = saveGoodsReceiptDraftSchema.safeParse({ ...draft, ...change });
    expect(issuePaths(result)).toContain(path);
  });

  it.each([
    ['damaged', 'accept', false],
    ['wrong_item', 'accept', false],
    ['damaged', 'return', true],
    ['damaged', 'claim', true],
    ['damaged', 'inspect', true],
    ['short', 'accept', true],
  ])('PUR-T00b TC3 %s with %s is accepted: %s', (kind, disposition, accepted) => {
    const result = saveGoodsReceiptDraftSchema.safeParse({
      ...draft,
      lines: [{ ...receiptLine, discrepancies: [{ ...discrepancy, kind, disposition }] }],
    });
    expect(result.success).toBe(accepted);
    if (!accepted) {
      expect(issuePaths(result)).toContain('lines.0.discrepancies.0.disposition');
    }
  });
});

describe('a missing quantity that is kept open', () => {
  const keptOpen = { ...discrepancy, disposition: 'keep_open' };
  const draftWith = (change: object, header: object = { expectedReceiptId: id }) => ({
    ...draft,
    ...header,
    lines: [{ ...receiptLine, discrepancies: [{ ...keptOpen, ...change }] }],
  });

  it('#2084 TC1 is accepted on a short line of an expected receipt', () => {
    const parsed = saveGoodsReceiptDraftSchema.parse(draftWith({}));

    expect(parsed.lines[0]?.discrepancies[0]?.disposition).toBe(keepOpenDisposition);
  });

  it.each(['excess', 'damaged', 'wrong_item'])('#2084 TC2 is refused for %s', (kind) => {
    const result = saveGoodsReceiptDraftSchema.safeParse(draftWith({ kind }));

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['lines', 0, 'discrepancies', 0, 'disposition'],
        message: purchasingMessages.keepOpenOnlyForShort,
      }),
    ]);
  });

  it('#2084 TC3 is refused on a goods receipt without an expected receipt', () => {
    const result = saveGoodsReceiptDraftSchema.safeParse(
      draftWith({}, { expectedReceiptId: null }),
    );

    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['expectedReceiptId'],
        message: purchasingMessages.keepOpenNeedsExpectedReceipt,
      }),
    ]);
  });

  it('#2084 TC4 is refused for a quantity of zero', () => {
    const result = saveGoodsReceiptDraftSchema.safeParse(
      draftWith({ quantity: { value: '0', unit: 'MTR' } }),
    );

    expect(issuePaths(result)).toEqual(['lines.0.discrepancies.0.quantity.value']);
  });

  it('#2084 TC5 changes nothing in a draft that keeps nothing open', () => {
    const parsed = saveGoodsReceiptDraftSchema.parse(draft);

    expect(parsed).toEqual({
      ...draft,
      photoFileIds: [],
      lines: [{ ...receiptLine, units: [{ ...receivedUnit, pallet: null }] }],
    });
  });

  it('#2084 TC6 is a decision, and not one of the four that end a discrepancy', () => {
    expect(discrepancyDispositions).toEqual(['accept', 'return', 'claim', 'inspect']);
    expect(discrepancyDecisions).toEqual([...discrepancyDispositions, 'keep_open']);
  });
});

describe('confirm and discard', () => {
  it('PUR-T00b TC4 needs the version to confirm', () => {
    expect(confirmGoodsReceiptSchema.safeParse(lifecycle).success).toBe(true);
    const { expectedVersion: _version, ...withoutVersion } = lifecycle;
    expect(confirmGoodsReceiptSchema.safeParse(withoutVersion).success).toBe(false);
  });

  it('PUR-T00b TC4 needs a non-blank reason to discard', () => {
    expect(
      discardGoodsReceiptDraftSchema.safeParse({ ...lifecycle, reason: 'Wrong supplier' }).success,
    ).toBe(true);
    expect(discardGoodsReceiptDraftSchema.safeParse({ ...lifecycle, reason: '  ' }).success).toBe(
      false,
    );
  });

  it('#20 TC4 discards without a business date and strips one that is sent', () => {
    const { businessDate: _date, ...withoutDate } = lifecycle;
    const command = { ...withoutDate, reason: 'Wrong supplier' };
    expect(discardGoodsReceiptDraftSchema.parse(command)).toEqual(command);
    expect(
      discardGoodsReceiptDraftSchema.parse({ ...command, businessDate: '2026-11-30' }),
    ).not.toHaveProperty('businessDate');
  });

  it('PUR-T00b TC4 needs a version 7 command id', () => {
    const wrongId = { ...lifecycle, commandId: versionFourId };
    expect(confirmGoodsReceiptSchema.safeParse(wrongId).success).toBe(false);
    expect(discardGoodsReceiptDraftSchema.safeParse({ ...wrongId, reason: 'x' }).success).toBe(
      false,
    );
  });
});

const person = { id, name: 'Receiver' };
const namedRef = { id, code: 'S1', name: 'Supplier one' };
const detailLine = {
  lineId: id,
  lineNumber: 1,
  purchaseOrder: { id, number: 'PO-1' },
  purchaseOrderLineId: id,
  item: namedRef,
  variant: null,
  expectedQuantity: meters,
  countedQuantity: { value: '130', unit: 'MTR' },
  acceptedQuantity: { value: '130', unit: 'MTR' },
  toLocation: { id, code: 'DOCK' },
  lot: null,
  units: [],
  discrepancies: [],
  toleranceCheck: {
    openQuantity: meters,
    overPercent: '5',
    underPercent: '5',
    approvalBeyond: true,
    result: 'over',
  },
  needsApproval: true,
};
const detail = {
  id,
  number: null,
  version: 1,
  status: 'draft',
  businessDate: '2026-11-30',
  supplier: namedRef,
  expectedReceiptId: null,
  deliveryNoteRef: null,
  vehicleRef: null,
  startedAt: '2026-11-30T08:00:00.000Z',
  confirmedAt: null,
  createdBy: person,
  lastSavedBy: person,
  needsApproval: true,
  movementId: null,
  unloading: {
    state: 'running',
    workedSeconds: 90,
    runningSince: '2026-11-30T08:05:00.000Z',
    events: [{ action: 'start', at: '2026-11-30T08:05:00.000Z', reason: null, by: person }],
  },
  waitingCharge: null,
  photoFileIds: [id],
  lines: [detailLine],
};

describe('goods receipt detail', () => {
  it('PUR-T00b TC5 accepts an over-tolerance line that needs approval', () => {
    expect(goodsReceiptDetailSchema.safeParse(detail).success).toBe(true);
  });

  it('PUR-T00b TC5 rejects an unknown tolerance result', () => {
    const line = {
      ...detailLine,
      toleranceCheck: { ...detailLine.toleranceCheck, result: 'near' },
    };
    expect(goodsReceiptDetailSchema.safeParse({ ...detail, lines: [line] }).success).toBe(false);
  });

  it('#2084 TC7 reads a line whose missing quantity is kept open', () => {
    const keptOpen = { ...discrepancy, discrepancyId: id, disposition: keepOpenDisposition };
    const result = goodsReceiptDetailSchema.safeParse({
      ...detail,
      lines: [{ ...detailLine, discrepancies: [keptOpen] }],
    });
    expect(result.success).toBe(true);
  });

  it('PUR-T00b TC5 needs both createdBy and lastSavedBy', () => {
    const { createdBy: _created, ...withoutCreator } = detail;
    const { lastSavedBy: _saved, ...withoutSaver } = detail;
    expect(goodsReceiptDetailSchema.safeParse(withoutCreator).success).toBe(false);
    expect(goodsReceiptDetailSchema.safeParse(withoutSaver).success).toBe(false);
  });

  it('PUR-T00b TC5 parses a confirmed detail with a movement and a draft with none', () => {
    const confirmed = { ...detail, status: 'confirmed', number: 'GRN-1', movementId: id };
    expect(goodsReceiptDetailSchema.safeParse(confirmed).success).toBe(true);
    expect(goodsReceiptDetailSchema.safeParse(detail).success).toBe(true);
  });
});

const event = {
  eventId: id,
  occurredAt: '2026-11-30T09:00:00.000Z',
  goodsReceiptId: id,
  number: 'GRN-1',
  branchId: id,
  supplierId: id,
  businessDate: '2026-11-30',
  movementId: id,
  lines: [
    {
      lineId: id,
      purchaseOrderLineId: id,
      itemId: id,
      variantId: null,
      acceptedQuantity: meters,
      toLocationId: id,
      lot: { code: 'L-9' },
      handlingUnits: [{ code: null, typeKey: 'pallet' }],
      inspectionRequired: true,
    },
  ],
};

describe('goods receipt confirmed event', () => {
  it('PUR-T00b TC6 accepts a good event and names it', () => {
    expect(goodsReceiptConfirmedEventSchema.safeParse(event).success).toBe(true);
    expect(purchasingEventNames.goodsReceiptConfirmed).toBe(
      'purchasing.goods_receipt_confirmed.v1',
    );
  });

  it('PUR-T00b TC6 rejects a line with no purchase order line or with a number as quantity', () => {
    const [line] = event.lines;
    const { purchaseOrderLineId: _removed, ...withoutOrderLine } = line ?? {};
    expect(
      goodsReceiptConfirmedEventSchema.safeParse({ ...event, lines: [withoutOrderLine] }).success,
    ).toBe(false);
    expect(
      goodsReceiptConfirmedEventSchema.safeParse({
        ...event,
        lines: [{ ...line, acceptedQuantity: 130 }],
      }).success,
    ).toBe(false);
  });
});

describe('over-receipt error', () => {
  it('PUR-T00b TC7 has a unique code', () => {
    const codes = Object.values(purchasingCommandErrors).map((error) => error.code);
    expect(new Set(codes).size).toBe(codes.length);
    expect(codes).toContain('over_receipt_not_approved');
  });

  it('PUR-T00b TC7 needs the line id in its detail', () => {
    const body = { openQuantity: meters, countedQuantity: meters, overPercent: '5' };
    expect(overReceiptDetailSchema.safeParse(body).success).toBe(false);
    expect(overReceiptDetailSchema.safeParse({ ...body, lineId: id }).success).toBe(true);
  });
});

describe('goods receipt paths', () => {
  it('DEMO-C1 TC8 puts the three paths under goods-receipts', () => {
    const { goodsReceiptDraft, confirmGoodsReceipt, discardGoodsReceiptDraft } =
      purchasingCommandPaths;
    for (const path of [goodsReceiptDraft, confirmGoodsReceipt, discardGoodsReceiptDraft]) {
      expect(path.startsWith('/v1/purchasing/goods-receipts')).toBe(true);
    }
  });
});

const unloadingCommand = {
  commandId: id,
  goodsReceiptId: id,
  action: 'pause',
  reason: 'Forklift is away',
};

describe('unloading command', () => {
  it('#142 TC1 parses with no businessDate and accepts only commandId, goodsReceiptId and action', () => {
    expect(recordUnloadingSchema.safeParse(unloadingCommand).success).toBe(true);
    expect(
      recordUnloadingSchema.safeParse({
        commandId: id,
        goodsReceiptId: id,
        action: 'start',
      }).success,
    ).toBe(true);
  });

  it('PUR-T13 TC1 refuses a pause with no reason and a reason on any other action', () => {
    const noReason = recordUnloadingSchema.safeParse({ ...unloadingCommand, reason: null });
    const extraReason = recordUnloadingSchema.safeParse({ ...unloadingCommand, action: 'resume' });
    expect(issuePaths(noReason)).toEqual(['reason']);
    expect(issuePaths(extraReason)).toEqual(['reason']);
  });

  it('PUR-T13 TC1 accepts a pause with a reason and a start with none', () => {
    expect(recordUnloadingSchema.safeParse(unloadingCommand).success).toBe(true);
    expect(
      recordUnloadingSchema.safeParse({ ...unloadingCommand, action: 'start', reason: undefined })
        .success,
    ).toBe(true);
  });

  it.each([
    ['an unknown action', { action: 'stop' }],
    ['a missing command id', { commandId: undefined }],
    ['a goods receipt id that is not a UUID', { goodsReceiptId: 'GRN-1' }],
  ])('PUR-T13 TC2 refuses %s', (_name, change) => {
    expect(recordUnloadingSchema.safeParse({ ...unloadingCommand, ...change }).success).toBe(false);
  });
});

describe('unloading on the goods receipt detail', () => {
  it('PUR-T13 TC3 parses a detail with an unloading timer and photos', () => {
    expect(goodsReceiptDetailSchema.safeParse(detail).success).toBe(true);
  });

  it.each([
    ['no unloading', { unloading: undefined }],
    ['negative worked seconds', { unloading: { ...detail.unloading, workedSeconds: -1 } }],
    ['fractional worked seconds', { unloading: { ...detail.unloading, workedSeconds: 1.5 } }],
    [
      'a plain date as the running start',
      { unloading: { ...detail.unloading, runningSince: '2026-11-30' } },
    ],
  ])('PUR-T13 TC3 refuses a detail with %s', (_name, change) => {
    expect(goodsReceiptDetailSchema.safeParse({ ...detail, ...change }).success).toBe(false);
  });

  it('PUR-T13 TC4 refuses a save with 21 photo ids', () => {
    const photoFileIds = Array.from({ length: 21 }, () => id);
    expect(saveGoodsReceiptDraftSchema.safeParse({ ...draft, photoFileIds }).success).toBe(false);
    expect(
      saveGoodsReceiptDraftSchema.safeParse({ ...draft, photoFileIds: photoFileIds.slice(1) })
        .success,
    ).toBe(true);
  });

  it('PUR-T13 TC4 saves with no photos when the caller sends none', () => {
    expect(saveGoodsReceiptDraftSchema.parse(draft).photoFileIds).toEqual([]);
  });

  it('PUR-T13 TC5 exports every new name from the package index', () => {
    const names = [
      'unloadingActions',
      'unloadingStates',
      'unloadingEventSchema',
      'unloadingSchema',
      'recordUnloadingSchema',
      'unloadingResultSchema',
    ];
    for (const name of names) expect(contracts).toHaveProperty(name);
    expect(contracts.purchasingCommandErrors).toHaveProperty('unloadingNotAllowed');
    expect(contracts.purchasingCommandErrors).toHaveProperty('unloadingStillOpen');
    expect(contracts.purchasingCommandPaths).toHaveProperty('recordUnloading');
    expect(contracts.purchasingCommandPaths).toHaveProperty('goodsReceiptPhoto');
  });
});

describe('lot dates on a goods receipt', () => {
  const draftWithLot = (dates: object) => ({
    ...draft,
    lines: [{ ...receiptLine, lot: { code: 'L-9', attributes: [], ...dates } }],
  });

  const refusedPathsOf = (dates: object) =>
    issuePaths(saveGoodsReceiptDraftSchema.safeParse(draftWithLot(dates)));

  it('#1541 TC1 leaves both dates out when the line states none', () => {
    const [line] = saveGoodsReceiptDraftSchema.parse(draft).lines;

    expect(line?.lot).toEqual({ code: 'L-9', attributes: [] });
  });

  it('#1541 TC2 refuses a manufacture date after the expiry date', () => {
    expect(refusedPathsOf({ manufactureDate: '2027-01-02', expiryDate: '2027-01-01' })).toEqual([
      'lines.0.lot.expiryDate',
    ]);
  });

  it('#1541 TC2 takes both dates on one day, or one date alone', () => {
    expect(refusedPathsOf({ manufactureDate: '2027-01-01', expiryDate: '2027-01-01' })).toEqual([]);
    expect(refusedPathsOf({ manufactureDate: '2027-01-02', expiryDate: null })).toEqual([]);
    expect(refusedPathsOf({ expiryDate: '2027-01-01' })).toEqual([]);
  });

  it('#1541 gives the dates back on the receipt', () => {
    const lot = {
      code: 'L-9',
      attributes: [],
      manufactureDate: '2026-12-20',
      expiryDate: '2028-12-20',
    };
    const read = goodsReceiptDetailSchema.parse({ ...detail, lines: [{ ...detailLine, lot }] });

    expect(read.lines[0]?.lot).toEqual(lot);
  });
});

describe('short-life lines at confirm', () => {
  it('#1541 TC3 leaves the confirmed lines out when none are sent, and keeps them when they are', () => {
    expect(confirmGoodsReceiptSchema.parse(lifecycle)).not.toHaveProperty(
      'shortLifeConfirmedLineIds',
    );
    expect(
      confirmGoodsReceiptSchema.parse({ ...lifecycle, shortLifeConfirmedLineIds: [id] })
        .shortLifeConfirmedLineIds,
    ).toEqual([id]);
  });

  it('#1541 TC3 refuses a confirmed line that is not an id', () => {
    expect(
      issuePaths(
        confirmGoodsReceiptSchema.safeParse({ ...lifecycle, shortLifeConfirmedLineIds: ['1'] }),
      ),
    ).toEqual(['shortLifeConfirmedLineIds.0']);
  });

  it('#1541 TC3 reads a result stored without warnings as having none', () => {
    const stored = {
      commandId: id,
      goodsReceiptId: id,
      version: 3,
      status: 'confirmed',
      movementId: id,
    };

    expect(goodsReceiptResultSchema.parse(stored).shortLifeWarnings).toEqual([]);
  });
});

describe('note on a goods receipt', () => {
  const longestNote = 'n'.repeat(500);

  it('#1742 TC1 keeps a trimmed note', () => {
    const parsed = saveGoodsReceiptDraftSchema.parse({ ...draft, note: `  ${longestNote}  ` });

    expect(parsed.note).toBe(longestNote);
  });

  it('#1742 TC1 leaves the note out when none is sent', () => {
    expect(saveGoodsReceiptDraftSchema.parse(draft)).not.toHaveProperty('note');
  });

  it.each([null, '', '   '])('#1742 TC1 takes %j as no note', (note) => {
    expect(saveGoodsReceiptDraftSchema.parse({ ...draft, note }).note).toBeNull();
  });

  it('#1742 TC2 refuses a note that is too long', () => {
    const refused = saveGoodsReceiptDraftSchema.safeParse({ ...draft, note: `${longestNote}n` });

    expect(issuePaths(refused)).toEqual(['note']);
    expect(refused.error?.issues[0]?.message).toBe('A note is at most 500 characters.');
  });

  it('#1742 TC2 refuses a note with a character the database cannot store', () => {
    const refused = saveGoodsReceiptDraftSchema.safeParse({ ...draft, note: 'torn\u0000box' });

    expect(issuePaths(refused)).toEqual(['note']);
  });

  it('#1742 TC3 reads an older receipt without a note', () => {
    expect(goodsReceiptDetailSchema.parse(detail).note).toBeNull();
    expect(goodsReceiptDetailSchema.parse({ ...detail, note: 'Two boxes wet' }).note).toBe(
      'Two boxes wet',
    );
  });
});

describe('package issues on a goods receipt', () => {
  it('#1745 TC4 reads an older receipt without flags', () => {
    expect(goodsReceiptDetailSchema.parse(detail).packageIssues).toEqual([]);
  });
});
