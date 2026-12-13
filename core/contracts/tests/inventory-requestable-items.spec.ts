import {
  requestableItemPageSchema,
  requestableItemQuerySchema,
  requestableItemSchema,
} from '../src/inventory-requestable-items';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const item = { itemId: id, code: 'item_a', name: 'Item A', baseUnit: 'KGM' };

function issuePaths(result: { error?: { issues: { path: PropertyKey[] }[] } }) {
  return result.error?.issues.map((issue) => issue.path.join('.')) ?? [];
}

describe('requestable items', () => {
  it('INS-T00a TC5 defaults the page size to 50 and trims the search', () => {
    expect(requestableItemQuerySchema.parse({}).pageSize).toBe(50);
    expect(requestableItemQuerySchema.parse({ search: ' ab ' }).search).toBe('ab');
  });

  it('INS-T00a TC5 refuses a blank search and a page size of 501', () => {
    expect(issuePaths(requestableItemQuerySchema.safeParse({ search: '   ' }))).toContain('search');
    expect(issuePaths(requestableItemQuerySchema.safeParse({ pageSize: 501 }))).toContain(
      'pageSize',
    );
  });

  it('INS-T00a TC5 accepts a base unit code and refuses one longer than the unit-code limit', () => {
    expect(requestableItemSchema.safeParse(item).success).toBe(true);
    const tooLong = requestableItemSchema.safeParse({ ...item, baseUnit: 'ABCDEFGHIJK' });
    expect(issuePaths(tooLong)).toContain('baseUnit');
  });

  it('INS-T00a TC5 accepts a page of items with a next page token', () => {
    const page = { rows: [item], nextPageToken: 'next' };
    expect(requestableItemPageSchema.safeParse(page).success).toBe(true);
  });
});
