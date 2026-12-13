import {
  documentHistoryPageSchema,
  documentHistoryQuerySchema,
  documentHistoryRowSchema,
  historyValueText,
  toDocumentHistoryPage,
  type StoredHistoryEntry,
} from '../src/document-history';

const firstSetId = '0199b2a0-7c31-7abc-8def-000000000001';
const refusedSetId = '0199b2a0-7c31-7abc-8def-000000000002';
const plainSetId = '0199b2a0-7c31-7abc-8def-000000000003';

let rowCounter = 0;
function storedRow(overrides: Partial<StoredHistoryEntry>): StoredHistoryEntry {
  rowCounter += 1;
  return {
    id: `0199b2a0-7c31-7abc-8def-0000000001${String(rowCounter).padStart(2, '0')}`,
    changeSetId: plainSetId,
    occurredAt: '2026-12-13T04:05:06.123456Z',
    actorType: 'user',
    actorLabel: 'Storekeeper One',
    action: 'update',
    fieldName: 'state',
    before: 'open',
    after: 'closed',
    ...overrides,
  };
}

describe('document history contract', () => {
  it('INS-T00b TC1 a history read without a page size gets fifty rows, and the limit is a hundred', () => {
    expect(documentHistoryQuerySchema.parse({}).pageSize).toBe(50);
    expect(documentHistoryQuerySchema.parse({ pageSize: '100' }).pageSize).toBe(100);
    expect(documentHistoryQuerySchema.safeParse({ pageSize: '101' }).success).toBe(false);
    expect(documentHistoryQuerySchema.safeParse({ pageSize: '0' }).success).toBe(false);
  });

  it.each([
    ['text', 'open', 'open'],
    ['a number', 3, '3'],
    ['a flag', true, 'true'],
    ['an object', { qty: '2.5', unit: 'KGM' }, '{"qty":"2.5","unit":"KGM"}'],
    ['nothing', null, null],
  ])('INS-T00b TC2 a stored value of %s shows as its text', (_kind, stored, shown) => {
    expect(historyValueText(stored)).toBe(shown);
  });

  it('INS-T00b TC3 a page drops refused saves and write-pipeline fields and keeps the order', () => {
    const page = toDocumentHistoryPage({
      items: [
        storedRow({ changeSetId: firstSetId, fieldName: 'note', before: null, after: 'first' }),
        storedRow({ changeSetId: firstSetId, fieldName: 'where_used', after: { rows: 2 } }),
        storedRow({ changeSetId: refusedSetId, fieldName: 'state', after: 'cancelled' }),
        storedRow({
          changeSetId: refusedSetId,
          fieldName: 'write_outcome',
          before: null,
          after: 'conflict',
        }),
        storedRow({ changeSetId: plainSetId, fieldName: 'state', before: 'open', after: 'closed' }),
        storedRow({
          changeSetId: plainSetId,
          fieldName: 'write_outcome',
          before: null,
          after: 'applied',
        }),
      ],
      nextCursor: 'cursor-2',
    });

    expect(page.rows.map((row) => [row.changeSetId, row.fieldName])).toEqual([
      [firstSetId, 'note'],
      [plainSetId, 'state'],
    ]);
    expect(page.rows[0]).toMatchObject({ before: null, after: 'first' });
    expect(page.nextPageToken).toBe('cursor-2');
    expect(documentHistoryPageSchema.safeParse(page).success).toBe(true);
  });

  it('INS-T00b TC3 a last page has no next page token', () => {
    expect(toDocumentHistoryPage({ items: [], nextCursor: null })).toEqual({
      rows: [],
      nextPageToken: null,
    });
  });

  it('INS-T00b TC4 a six-digit fraction passes and an unknown actor type is refused', () => {
    const row = toDocumentHistoryPage({ items: [storedRow({})], nextCursor: null }).rows[0];
    expect(documentHistoryRowSchema.safeParse(row).success).toBe(true);
    expect(documentHistoryRowSchema.safeParse({ ...row, actorType: 'robot' }).success).toBe(false);
  });
});
