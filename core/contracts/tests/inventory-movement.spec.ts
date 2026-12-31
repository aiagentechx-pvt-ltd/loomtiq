import {
  movementLineSchema,
  movementListQuerySchema,
  movementPageSchema,
  movementQuerySchema,
  movementViewSchema,
} from '../src/inventory-movement';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const place = { locationId: id, code: 'STO-A1', status: 'available' };
const line = {
  lineId: id,
  lineNumber: 1,
  item: { id, code: 'item_a', name: 'Item A' },
  variant: null,
  from: place,
  to: place,
  quantity: { value: '2.500000', unit: 'KGM' },
  baseQuantity: { value: '2.500000', unit: 'KGM' },
};
const summary = {
  movementId: id,
  movementType: 'transfer',
  postedAt: '2026-12-18T10:30:00.000Z',
  businessDate: '2026-12-18',
  postedBy: { id, name: 'User A' },
  reasonCode: null,
  sourceDocument: null,
  reversalOf: null,
  lineCount: 1,
};
const view = { ...summary, note: null, lines: [line], nextPageToken: null };

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('movement read shapes', () => {
  it('INV-MV01 TC1 a view parses and bad values are refused', () => {
    expect(movementViewSchema.safeParse(view).success).toBe(true);
    expect(issuePaths(movementViewSchema.safeParse({ ...view, lineCount: 0 }))).toContain(
      'lineCount',
    );
    expect(issuePaths(movementViewSchema.safeParse({ ...view, movementId: 'abc' }))).toContain(
      'movementId',
    );
    const negative = { ...line, quantity: { value: '-1.000000', unit: 'KGM' } };
    expect(issuePaths(movementViewSchema.safeParse({ ...view, lines: [negative] }))).toContain(
      'lines.0.quantity.value',
    );
  });

  it('INV-MV01 TC2 either query defaults the page size to 50 and refuses 501', () => {
    for (const schema of [movementQuerySchema, movementListQuerySchema]) {
      expect(schema.parse({}).pageSize).toBe(50);
      expect(issuePaths(schema.safeParse({ pageSize: 501 }))).toContain('pageSize');
    }
  });

  it('#1827 TC1 accepts the filters', () => {
    expect(
      movementListQuerySchema.parse({
        movementType: 'transfer',
        from: '2026-12-01',
        to: '2026-12-18',
      }),
    ).toMatchObject({
      movementType: 'transfer',
      from: '2026-12-01',
      to: '2026-12-18',
    });
  });

  it('#1827 TC2 refuses dates in the wrong order', () => {
    expect(
      issuePaths(
        movementListQuerySchema.safeParse({ from: '2026-12-18', to: '2026-12-01' }),
      ),
    ).toContain('from');
    expect(issuePaths(movementListQuerySchema.safeParse({ movementType: '' }))).toContain(
      'movementType',
    );
  });

  it('#1827 TC3 reads an older query', () => {
    expect(movementListQuerySchema.parse({})).toEqual({ pageSize: 50 });
    expect(movementListQuerySchema.parse({ pageSize: 20, pageToken: 'next' })).toEqual({
      pageSize: 20,
      pageToken: 'next',
    });
  });

  it('#1563 TC3 reads a line with the lot conversion it used, with null, and without one', () => {
    const used = { value: '1.320000', direction: 'divide' };

    expect(movementLineSchema.parse({ ...line, lotConversion: used }).lotConversion).toEqual(used);
    expect(movementLineSchema.parse({ ...line, lotConversion: null }).lotConversion).toBeNull();
    expect(movementLineSchema.parse(line)).toEqual(line);
  });

  it('INV-MV01 TC3 a page requires the next page token and accepts null', () => {
    expect(movementPageSchema.safeParse({ rows: [summary], nextPageToken: null }).success).toBe(
      true,
    );
    expect(issuePaths(movementPageSchema.safeParse({ rows: [summary] }))).toContain(
      'nextPageToken',
    );
    const { nextPageToken: _omitted, ...withoutToken } = view;
    expect(issuePaths(movementViewSchema.safeParse(withoutToken))).toContain('nextPageToken');
  });
});
