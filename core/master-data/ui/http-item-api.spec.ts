import { httpItemApi } from './http-item-api';

const emptyPage = { rows: [], nextAfterCode: null, counts: { active: 0, inactive: 0 } };
const firstPage = {
  status: 'active',
  search: ' ',
  itemClass: null,
  incomplete: false,
  afterCode: null,
  pageSize: 25,
} as const;

function answering(body: unknown, status = 200) {
  return vi.fn(() => Promise.resolve(Response.json({ ['data']: body }, { status })));
}

describe('item api over HTTP', () => {
  it('#1470 TC3 sends the filters that are set and leaves out the others', async () => {
    const fetchImpl = answering(emptyPage);
    const api = httpItemApi(fetchImpl);

    await api.list(firstPage);
    await api.list({
      ...firstPage,
      search: 'a&b',
      itemClass: 'class_a',
      incomplete: true,
      afterCode: 'A-9',
    });

    expect(fetchImpl.mock.calls.map(([path]: unknown[]) => path)).toEqual([
      '/master-data/items?status=active&pageSize=25',
      '/master-data/items?status=active&pageSize=25&search=a%26b&itemClass=class_a&incomplete=true&afterCode=A-9',
    ]);
  });

  it('#1470 TC5 fails when the server refuses the read', async () => {
    await expect(httpItemApi(answering(null, 403)).definitions()).rejects.toThrow(
      'GET /master-data/item-definitions answered 403',
    );
  });
});
