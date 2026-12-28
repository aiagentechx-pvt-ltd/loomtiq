import {
  assignInspectionRequestSchema,
  cancelInspectionRequestSchema,
  createInspectionRequestSchema,
  inspectionAssigneesSchema,
  inspectionRequestStates,
  inspectionSources,
  markRequestReadySchema,
  qualityMessages,
  qualityReadPaths,
  qualityStockKeyErrors,
  requestStockKeySchema,
  worklistPageSchema,
  worklistQuerySchema,
  worklistRowSchema,
} from '../src/quality-request';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';
const meters = { value: '120', unit: 'MTR' };

const request = {
  commandId: id,
  kind: 'incoming',
  source: 'manual',
  sourceDocument: null,
  itemId: id,
  variantId: null,
  supplierId: null,
  lot: { lotCode: 'L-9', quantity: meters, units: [] },
  dueDate: null,
  previousRequestId: null,
};

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('create inspection request', () => {
  it('QA-T00 TC1 accepts a body from the screen and defaults priority and note', () => {
    const parsed = createInspectionRequestSchema.parse(request);
    expect(parsed.priority).toBe('normal');
    expect(parsed.note).toBeNull();
  });

  it.each([
    ['a blank lot code', { lot: { ...request.lot, lotCode: '' } }, 'lot.lotCode'],
    [
      'a zero quantity',
      { lot: { ...request.lot, quantity: { value: '0', unit: 'MTR' } } },
      'lot.quantity.value',
    ],
    [
      '501 units',
      {
        lot: {
          ...request.lot,
          units: Array.from({ length: 501 }, () => ({
            label: 'D1',
            typeKey: 'drum',
            quantity: null,
          })),
        },
      },
      'lot.units',
    ],
    ['no itemId', { itemId: undefined }, 'itemId'],
  ])('QA-T00 TC1 and TC2 reject %s, naming the field', (_name, change, path) => {
    const result = createInspectionRequestSchema.safeParse({ ...request, ...change });
    expect(issuePaths(result)).toContain(path);
  });

  it('QA-T00 TC2 needs a source document for a goods receipt request', () => {
    const result = createInspectionRequestSchema.safeParse({ ...request, source: 'goods_receipt' });
    expect(issuePaths(result)).toContain('sourceDocument');
    expect(createInspectionRequestSchema.safeParse(request).success).toBe(true);
  });

  it.each([
    ['no source document', null],
    [
      'a source document of another module',
      { module: 'purchasing', type: 'doc_a', id: 'D-1', lineId: null },
    ],
  ])('#1481 TC1 refuses production output with %s', (_name, sourceDocument) => {
    const result = createInspectionRequestSchema.safeParse({
      ...request,
      source: 'production_output',
      sourceDocument,
    });
    expect(issuePaths(result)).toEqual(['sourceDocument']);
    expect(result.error?.issues[0]?.message).toBe(qualityMessages.productionDocumentRequired);
  });

  it('#1481 TC2 accepts production output that names its production document', () => {
    const output = {
      ...request,
      source: 'production_output',
      sourceDocument: { module: 'production', type: 'doc_a', id: 'D-1', lineId: null },
    };
    expect(createInspectionRequestSchema.safeParse(output).success).toBe(true);
  });

  it('#1481 TC5 still refuses an unknown source', () => {
    const result = createInspectionRequestSchema.safeParse({ ...request, source: 'found' });
    expect(issuePaths(result)).toEqual(['source']);
  });

  it('QA-T00 TC3 accepts a request with no supplier and no variant', () => {
    const result = createInspectionRequestSchema.safeParse({
      ...request,
      supplierId: null,
      variantId: null,
    });
    expect(result.success).toBe(true);
  });
});

describe('cancel and mark ready', () => {
  const body = { commandId: id, requestId: id, expectedVersion: 1 };

  it('QA-T00 TC4 needs a reason of 1 to 200 characters to cancel', () => {
    const cancel = (reason: string) =>
      cancelInspectionRequestSchema.safeParse({ ...body, reason }).success;
    expect(cancel('Duplicate')).toBe(true);
    expect(cancel('  ')).toBe(false);
    expect(cancel('x'.repeat(201))).toBe(false);
  });

  it('QA-T00 TC4 needs a version of at least 1 and a version 7 command id', () => {
    for (const schema of [markRequestReadySchema, cancelInspectionRequestSchema]) {
      const full = { ...body, reason: 'Duplicate' };
      expect(schema.safeParse(full).success).toBe(true);
      expect(schema.safeParse({ ...full, expectedVersion: 0 }).success).toBe(false);
      expect(schema.safeParse({ ...full, commandId: versionFourId }).success).toBe(false);
    }
  });
});

describe('worklist', () => {
  it('QA-T00 TC5 defaults the page size to 50 and rejects 501, an unknown state and kind', () => {
    expect(worklistQuerySchema.parse({}).pageSize).toBe(50);
    expect(worklistQuerySchema.safeParse({ pageSize: 501 }).success).toBe(false);
    expect(worklistQuerySchema.safeParse({ state: 'lost' }).success).toBe(false);
    expect(worklistQuerySchema.safeParse({ kind: 'lost' }).success).toBe(false);
  });

  const namedRef = { id, code: 'I1', name: 'Item one' };
  const row = {
    requestId: id,
    number: 'IR-1',
    version: 1,
    kind: 'incoming',
    source: 'manual',
    state: 'needs_standard',
    priority: 'normal',
    item: namedRef,
    variant: null,
    supplier: null,
    lot: { code: 'L-9', quantity: meters },
    dueDate: null,
    isOverdue: false,
    concessionAsked: false,
    standard: null,
    inspector: null,
  };
  const countsByState = inspectionRequestStates.map((state) => ({ state, count: 0 }));

  it('QA-T00 TC6 accepts a page with counts for every state and null standard and inspector', () => {
    const page = { rows: [row], nextPageToken: null, countsByState };
    expect(worklistPageSchema.safeParse(page).success).toBe(true);
  });

  it('#1758 TC1 reads an older worklist, where nobody is assigned', () => {
    const page = worklistPageSchema.parse({ rows: [row], nextPageToken: null, countsByState });
    expect(page.rows[0]?.assignee).toBeUndefined();
  });

  it('#1758 TC1 reads the person a request is given to', () => {
    const assignee = { id, name: 'Inspector A' };
    expect(worklistRowSchema.parse({ ...row, assignee }).assignee).toEqual(assignee);
    expect(worklistRowSchema.parse({ ...row, assignee: null }).assignee).toBeNull();
  });

  it.each([
    { sent: undefined, mine: undefined },
    { sent: 'true', mine: true },
    { sent: 'false', mine: false },
  ])('#1758 asks for the requests of the caller with mine as $sent', ({ sent, mine }) => {
    expect(worklistQuerySchema.parse({ mine: sent }).mine).toBe(mine);
  });

  it('QA-T00 TC6 rejects a quantity given as a JavaScript number', () => {
    const numeric = { ...row, lot: { code: 'L-9', quantity: 120 } };
    const page = { rows: [numeric], nextPageToken: null, countsByState };
    expect(worklistPageSchema.safeParse(page).success).toBe(false);
  });
});

describe('assign an inspection request', () => {
  const assignment = { commandId: id, requestId: id, expectedVersion: 1, assigneeId: id };

  it('#1758 TC2 gives a request to a person, or takes it back', () => {
    expect(assignInspectionRequestSchema.parse(assignment)).toEqual(assignment);
    const takenBack = { ...assignment, assigneeId: null };
    expect(assignInspectionRequestSchema.parse(takenBack)).toEqual(takenBack);
  });

  it.each(['commandId', 'expectedVersion', 'assigneeId'])(
    '#1758 TC2 needs an id and a version: refuses an assignment without %s',
    (field) => {
      const result = assignInspectionRequestSchema.safeParse({ ...assignment, [field]: undefined });
      expect(issuePaths(result)).toEqual([field]);
    },
  );

  it('#1758 lists the people a request can be given to', () => {
    const list = { people: [{ id, name: 'Inspector A' }] };
    expect(inspectionAssigneesSchema.parse(list)).toEqual(list);
  });
});

describe('inspection progress on a worklist row', () => {
  const row = {
    requestId: id,
    number: 'IR-00001',
    version: 1,
    kind: 'incoming',
    source: 'manual',
    state: 'in_progress',
    priority: 'normal',
    item: { id, code: 'item_a', name: 'Item A' },
    variant: null,
    supplier: null,
    lot: { code: 'L-9', quantity: meters },
    dueDate: null,
    isOverdue: false,
    concessionAsked: false,
    standard: null,
    inspector: null,
  };

  it('#1270 TC4 reads a row with and without the time its decision has waited since', () => {
    const inProgress = { ...row, decisionWaitingSince: null };
    const waiting = {
      ...row,
      state: 'awaiting_decision',
      decisionWaitingSince: '2026-12-10T09:30:00.000Z',
    };
    expect(worklistRowSchema.parse(row)).toEqual(row);
    expect(worklistRowSchema.parse(inProgress)).toEqual(inProgress);
    expect(worklistRowSchema.parse(waiting)).toEqual(waiting);
  });

  it('#2042 TC7 reads a row with and without its round and the request it follows', () => {
    const followUp = { ...row, previousRequestId: id, round: 2 };
    expect(worklistRowSchema.parse(row)).toEqual(row);
    expect(worklistRowSchema.parse(followUp)).toEqual(followUp);
  });

  it('FPI-03 TC3 parses rows with and without inspection and refuses units total 0', () => {
    const withProgress = { ...row, inspection: { unitsFinished: 0, unitsTotal: 4 } };
    const noUnits = { ...row, inspection: { unitsFinished: 0, unitsTotal: 0 } };
    expect(worklistRowSchema.safeParse(row).success).toBe(true);
    expect(worklistRowSchema.parse(withProgress).inspection).toEqual({
      unitsFinished: 0,
      unitsTotal: 4,
    });
    expect(worklistRowSchema.safeParse(noUnits).success).toBe(false);
  });
});

describe('place on a worklist row', () => {
  const namedRef = { id, code: 'I1', name: 'Item one' };
  const row = {
    requestId: id,
    number: 'IR-00001',
    version: 1,
    kind: 'incoming',
    source: 'manual',
    state: 'requested',
    priority: 'normal',
    item: namedRef,
    variant: null,
    supplier: null,
    lot: { code: 'L-9', quantity: meters },
    dueDate: null,
    isOverdue: false,
    concessionAsked: false,
    standard: null,
    inspector: null,
  };
  const place = { locationId: id, code: 'INS-01', name: 'Inspection area' };
  const parseRow = (change: object) => worklistRowSchema.safeParse({ ...row, ...change });

  it('INS-T00a TC3 accepts a row with a place, with a null place and without the key', () => {
    expect(parseRow({ place }).success).toBe(true);
    expect(parseRow({ place: null }).success).toBe(true);
    expect(parseRow({}).success).toBe(true);
  });

  it('INS-T00a TC3 refuses a place with no code', () => {
    const result = parseRow({ place: { locationId: id, name: 'Inspection area' } });
    expect(issuePaths(result)).toContain('place.code');
  });
});

describe('lots on a worklist row', () => {
  const row = {
    requestId: id,
    number: 'IR-00001',
    version: 1,
    kind: 'incoming',
    source: 'manual',
    state: 'requested',
    priority: 'normal',
    item: { id, code: 'I1', name: 'Item one' },
    variant: null,
    supplier: null,
    lot: { code: 'GRN-1-1', quantity: meters },
    dueDate: null,
    isOverdue: false,
    concessionAsked: false,
    standard: null,
    inspector: null,
  };
  const lotA = { code: 'LOT-A', quantity: meters, handlingUnitCodes: ['U-1', 'U-2'] };
  const lotB = { code: 'LOT-B', quantity: meters, handlingUnitCodes: ['U-3'] };

  it('#1643 TC6 keeps every lot with the units of each', () => {
    expect(worklistRowSchema.parse({ ...row, lots: [lotA, lotB] }).lots).toEqual([lotA, lotB]);
  });

  it('#1643 TC3 reads a row that lists no lots', () => {
    expect(worklistRowSchema.parse(row)).toEqual(row);
  });

  it.each([
    ['a list of one lot', [lotA], 'lots'],
    ['a lot with no unit', [lotA, { ...lotB, handlingUnitCodes: [] }], 'lots.1.handlingUnitCodes'],
  ])('#1643 TC6 refuses %s', (_name, lots, path) => {
    expect(issuePaths(worklistRowSchema.safeParse({ ...row, lots }))).toEqual([path]);
  });
});

describe('constants', () => {
  it('QA-T00 TC7 keeps the design states in order and the four sources', () => {
    expect(inspectionRequestStates).toEqual([
      'needs_standard',
      'requested',
      'ready',
      'in_progress',
      'awaiting_decision',
      'decided',
      'cancelled',
    ]);
    expect(inspectionSources).toEqual(['goods_receipt', 'manual', 'import', 'production_output']);
  });
});

describe('stock key on a request', () => {
  it('DEMO-C1 TC4 defaults the stock key to null and keeps a text one', () => {
    expect(createInspectionRequestSchema.parse(request).stockKeyId).toBeNull();
    expect(
      createInspectionRequestSchema.parse({ ...request, stockKeyId: 'key-1' }).stockKeyId,
    ).toBe('key-1');
    expect(qualityReadPaths.request).toBe('/v1/quality/requests/{requestId}');
  });
});

describe('several stock keys on a request', () => {
  const keyOne = {
    stockKeyId: 'key-1',
    handlingUnitCode: 'U-1',
    quantity: { value: '60', unit: 'MTR' },
  };
  const keyTwo = {
    stockKeyId: 'key-2',
    handlingUnitCode: 'U-2',
    quantity: { value: '60', unit: 'MTR' },
  };
  const withKeys = (stockKeys: unknown[], change: object = {}) => ({
    ...request,
    stockKeys,
    ...change,
  });

  it('QUA-U1 TC1 parses an existing body unchanged, with no stock keys', () => {
    const parsed = createInspectionRequestSchema.parse(request);
    expect(parsed.stockKeys).toEqual([]);
    expect(parsed.stockKeyId).toBeNull();
  });

  it('QUA-U1 TC2 parses a body with two keys and keeps their order', () => {
    const parsed = createInspectionRequestSchema.parse(withKeys([keyTwo, keyOne]));
    expect(parsed.stockKeys.map((key) => key.stockKeyId)).toEqual(['key-2', 'key-1']);
  });

  it('QUA-U1 TC3 refuses stock keys together with a stock key id at stockKeys', () => {
    const result = createInspectionRequestSchema.safeParse(
      withKeys([keyOne, keyTwo], { stockKeyId: 'key-9' }),
    );
    expect(issuePaths(result)).toEqual(['stockKeys']);
  });

  it.each([
    ['a repeated stock key', [keyOne, keyOne], 'stockKeys.1.stockKeyId'],
    [
      'a unit other than the lot unit',
      [{ ...keyOne, quantity: { value: '60', unit: 'KGM' } }],
      'stockKeys.0.quantity.unit',
    ],
    [
      'a quantity of zero',
      [{ ...keyOne, quantity: { value: '0', unit: 'MTR' } }],
      'stockKeys.0.quantity.value',
    ],
    [
      '501 keys',
      Array.from({ length: 501 }, (_, index) => ({ ...keyOne, stockKeyId: `k${index}` })),
      'stockKeys',
    ],
  ])('QUA-U1 TC4 refuses %s at its path', (_name, stockKeys, path) => {
    const result = createInspectionRequestSchema.safeParse(withKeys(stockKeys));
    expect(issuePaths(result)).toContain(path);
  });

  it('QUA-U1 TC4 names every broken rule at once: the missing document, the two key forms and the repeated key', () => {
    const result = createInspectionRequestSchema.safeParse(
      withKeys([keyOne, keyOne], {
        source: 'goods_receipt',
        sourceDocument: null,
        stockKeyId: 'key-9',
      }),
    );
    expect(issuePaths(result)).toEqual(
      expect.arrayContaining(['sourceDocument', 'stockKeys', 'stockKeys.1.stockKeyId']),
    );
  });

  it('QUA-U1 TC5 accepts a worklist row with or without a unit count and refuses 0', () => {
    const row = {
      requestId: id,
      number: 'IR-00001',
      version: 1,
      kind: 'incoming',
      source: 'manual',
      state: 'requested',
      priority: 'normal',
      item: { id, code: 'I1', name: 'Item one' },
      variant: null,
      supplier: null,
      lot: { code: 'L-9', quantity: meters },
      dueDate: null,
      isOverdue: false,
      concessionAsked: false,
      standard: null,
      inspector: null,
    };
    expect(worklistRowSchema.safeParse({ ...row, unitCount: 3 }).success).toBe(true);
    expect(worklistRowSchema.safeParse(row).success).toBe(true);
    expect(issuePaths(worklistRowSchema.safeParse({ ...row, unitCount: 0 }))).toContain(
      'unitCount',
    );
  });

  it('#1006 TC8 takes the receipt filter as all three of module, type and id, or none', () => {
    const receipt = {
      receiptModule: 'purchasing',
      receiptType: 'goods_receipt',
      receiptId: 'GR-1',
    };
    expect(worklistQuerySchema.safeParse(receipt).success).toBe(true);
    expect(worklistQuerySchema.safeParse({}).success).toBe(true);
    for (const missing of Object.keys(receipt)) {
      const partial = Object.fromEntries(
        Object.entries(receipt).filter(([key]) => key !== missing),
      );
      const result = worklistQuerySchema.safeParse(partial);
      expect(result.success).toBe(false);
      expect(issuePaths(result)).toContain('receiptId');
    }
    expect(worklistQuerySchema.safeParse({ ...receipt, receiptModule: '' }).success).toBe(false);
  });

  it('#1001 TC1 takes an optional standard code on the worklist query and on a started request', () => {
    expect(worklistQuerySchema.parse({}).standardCode).toBeUndefined();
    expect(worklistQuerySchema.parse({ standardCode: 'standard_a' }).standardCode).toBe(
      'standard_a',
    );
    expect(worklistQuerySchema.safeParse({ standardCode: '' }).success).toBe(false);
    const row = {
      requestId: id,
      number: 'IR-00001',
      version: 1,
      kind: 'incoming',
      source: 'manual',
      state: 'in_progress',
      priority: 'normal',
      item: { id, code: 'I1', name: 'Item one' },
      variant: null,
      supplier: null,
      lot: { code: 'L-9', quantity: meters },
      dueDate: null,
      isOverdue: false,
      concessionAsked: false,
      standard: null,
      inspector: null,
    };
    const inspectionStandard = { code: 'standard_a', label: 'Standard A' };
    expect(worklistRowSchema.safeParse({ ...row, inspectionStandard }).success).toBe(true);
    expect(worklistRowSchema.safeParse(row).success).toBe(true);
    expect(
      issuePaths(
        worklistRowSchema.safeParse({ ...row, inspectionStandard: { code: 'x', label: '' } }),
      ),
    ).toContain('inspectionStandard.label');
  });

  it('#1643 TC1 takes the lot of each stock key when the units are of several lots', () => {
    const stockKeys = [
      { ...keyOne, lotCode: 'LOT-A' },
      { ...keyTwo, lotCode: 'LOT-B' },
    ];
    const parsed = createInspectionRequestSchema.parse(
      withKeys(stockKeys, { lot: { ...request.lot, lotCode: 'GRN-1-1' } }),
    );
    expect(parsed.stockKeys).toEqual(stockKeys);
  });

  it.each([
    ['another lot than the one all its units are of', ['LOT-A', 'LOT-A'], 'LOT-B'],
    ['one lot for units of several', ['LOT-A', 'LOT-B'], 'LOT-A'],
  ])('#1643 TC1 refuses a request that names %s', (_name, [lotOne, lotTwo], lotCode) => {
    const stockKeys = [
      { ...keyOne, lotCode: lotOne },
      { ...keyTwo, lotCode: lotTwo },
    ];
    const result = createInspectionRequestSchema.safeParse(
      withKeys(stockKeys, { lot: { ...request.lot, lotCode } }),
    );
    expect(issuePaths(result)).toEqual(['lot.lotCode']);
  });

  it('#1643 TC2 takes a request that names the lot all its units are of', () => {
    const stockKeys = [keyOne, keyTwo].map((key) => ({ ...key, lotCode: request.lot.lotCode }));
    expect(createInspectionRequestSchema.safeParse(withKeys(stockKeys)).success).toBe(true);
  });

  it('#1643 TC1 refuses a lot on some of the stock keys only, naming the key without one', () => {
    const result = createInspectionRequestSchema.safeParse(
      withKeys([{ ...keyOne, lotCode: request.lot.lotCode }, keyTwo]),
    );
    expect(issuePaths(result)).toEqual(['stockKeys.1.lotCode']);
  });

  it('#1643 TC3 adds nothing to a stock key that states no lot', () => {
    expect(createInspectionRequestSchema.parse(withKeys([keyOne])).stockKeys).toEqual([keyOne]);
  });

  it('QUA-U1 TC6 exports the stock key schema and the do-not-add-up error', () => {
    expect(requestStockKeySchema.safeParse(keyOne).success).toBe(true);
    expect(qualityStockKeyErrors.doNotAddUp.code).toBe('stock_keys_do_not_add_up');
  });

  it('#1019 exports the refusal of stock another request holds', () => {
    expect(qualityStockKeyErrors.underInspection.code).toBe('stock_key_under_inspection');
  });
});
