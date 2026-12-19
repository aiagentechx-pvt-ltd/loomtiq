import { onSiteVisitsQuerySchema, onSiteVisitsSchema } from '../src/gate-visit';
import { locationListQuerySchema, locationListSchema } from '../src/inventory-read';
import { unitParentOptionsQuerySchema, unitParentOptionsSchema } from '../src/org-unit';

const companyId = '0199b2a0-7c31-7abc-8def-000000000010';

const parseParentQuery = (query: object) =>
  unitParentOptionsQuerySchema.safeParse({ level: 'region', ...query });

const queries = [
  { name: 'places', parse: (query: object) => locationListQuerySchema.safeParse(query) },
  { name: 'parent options', parse: parseParentQuery },
  { name: 'on-site visits', parse: (query: object) => onSiteVisitsQuerySchema.safeParse(query) },
];

const pages = [
  { name: 'places', parse: (page: object) => locationListSchema.safeParse(page) },
  {
    name: 'parent options',
    parse: (page: object) =>
      unitParentOptionsSchema.safeParse({ level: 'region', parentLevel: 'company', ...page }),
  },
  {
    name: 'on-site visits',
    parse: (page: object) => onSiteVisitsSchema.safeParse({ total: 0, ...page }),
  },
];

describe('paged place, unit-parent and on-site reads', () => {
  it('PICK-01 TC1 the three queries default and bound their page size', () => {
    for (const { name, parse } of queries) {
      expect(parse({}).data?.pageSize, name).toBe(50);
      expect(parse({ pageSize: 501 }).success, name).toBe(false);
    }
  });

  it('PICK-01 TC1 a blank search is refused on the place and parent queries', () => {
    expect(locationListQuerySchema.safeParse({ search: '   ' }).success).toBe(false);
    expect(parseParentQuery({ search: '   ' }).success).toBe(false);
  });

  it('PICK-01 TC2 each page needs a next page token, and null means the last page', () => {
    for (const { name, parse } of pages) {
      expect(parse({ rows: [] }).success, name).toBe(false);
      expect(parse({ rows: [], nextPageToken: null }).success, name).toBe(true);
    }
  });

  it('#741 TC4 the on-site page needs a non-negative whole total that may exceed the rows', () => {
    const page = { rows: [], nextPageToken: null };
    expect(onSiteVisitsSchema.safeParse(page).success).toBe(false);
    expect(onSiteVisitsSchema.safeParse({ ...page, total: 0 }).success).toBe(true);
    expect(onSiteVisitsSchema.safeParse({ ...page, total: 120 }).success).toBe(true);
    for (const bad of [-1, 1.5, '3', null]) {
      expect(onSiteVisitsSchema.safeParse({ ...page, total: bad }).success).toBe(false);
    }
  });

  it('PICK-01 TC3 a company id that is not a UUID is refused', () => {
    expect(parseParentQuery({ companyId: 'not-a-uuid' }).success).toBe(false);
    expect(parseParentQuery({ companyId }).success).toBe(true);
  });
});
