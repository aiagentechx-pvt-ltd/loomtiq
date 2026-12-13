import {
  cancelInspectionRequestSchema,
  createInspectionRequestSchema,
  inspectionRequestStates,
  inspectionSources,
  markRequestReadySchema,
  qualityReadPaths,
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

  it('QA-T00 TC6 rejects a quantity given as a JavaScript number', () => {
    const numeric = { ...row, lot: { code: 'L-9', quantity: 120 } };
    const page = { rows: [numeric], nextPageToken: null, countsByState };
    expect(worklistPageSchema.safeParse(page).success).toBe(false);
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

describe('constants', () => {
  it('QA-T00 TC7 keeps the design states in order and the three sources', () => {
    expect(inspectionRequestStates).toEqual([
      'needs_standard',
      'requested',
      'ready',
      'in_progress',
      'awaiting_decision',
      'decided',
      'cancelled',
    ]);
    expect(inspectionSources).toEqual(['goods_receipt', 'manual', 'import']);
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
