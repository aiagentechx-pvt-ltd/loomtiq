import { httpItemApi } from './http-item-api';
import { sampleItem, sampleVariant } from './item-sample';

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

  it('#1471 answers null for an item that does not exist', async () => {
    const fetchImpl = answering(null, 404);

    expect(await httpItemApi(fetchImpl).get('a/b')).toBeNull();
    expect(fetchImpl).toHaveBeenCalledWith('/master-data/items/a%2Fb', expect.anything());
  });

  it('#1471 creates with POST and updates with PATCH', async () => {
    const item = sampleItem(1);
    const fetchImpl = answering(item);
    const api = httpItemApi(fetchImpl);
    const { code, name, baseUnitId, baseDecimals, roundMode } = item;

    const created = await api.create({ code, name, baseUnitId, baseDecimals, roundMode });
    await api.update(item.id, { name, active: false, version: 1 });

    expect(created).toMatchObject({ ok: true, record: { code } });
    expect(fetchImpl.mock.calls).toMatchObject([
      ['/master-data/items', { method: 'POST' }],
      [
        `/master-data/items/${item.id}`,
        { method: 'PATCH', body: JSON.stringify({ name, active: false, version: 1 }) },
      ],
    ]);
  });

  it('#1471 returns a refusal, and throws when the server did not judge the save', async () => {
    const refusal = { code: 'WRITE-001', message: 'Refused.' };
    const update = { name: 'Item', active: true, version: 1 };
    const refusing = httpItemApi(() => Promise.resolve(Response.json(refusal, { status: 400 })));
    const failing = httpItemApi(() => Promise.resolve(new Response('', { status: 502 })));

    expect(await refusing.update('item', update)).toEqual({ ok: false, failure: refusal });
    await expect(failing.update('item', update)).rejects.toThrow('The server answered 502');
  });

  it('#1472 reads, creates and updates the variants under their item', async () => {
    const variant = sampleVariant(1);
    const { itemId, code, label, sku, gtin } = variant;
    const reading = answering([variant]);
    const writing = answering(variant);
    const api = httpItemApi(writing);

    const variants = await httpItemApi(reading).variants(itemId);
    await api.createVariant({ itemId, code, label, sku, gtin });
    await api.updateVariant(
      { itemId, variantId: variant.id },
      { label, sku, gtin, active: false, version: 1 },
    );

    const path = `/master-data/items/${itemId}/variants`;
    expect(variants).toEqual([variant]);
    expect(reading).toHaveBeenCalledWith(path, expect.anything());
    expect(writing.mock.calls).toMatchObject([
      [path, { method: 'POST' }],
      [`${path}/${variant.id}`, { method: 'PATCH' }],
    ]);
  });

  const formats = { fileFormat: 'csv', decimalSeparator: ',', dateFormat: 'DD/MM/YYYY' } as const;

  it('#1473 sends the file and what describes it as the two parts of an upload', async () => {
    const file = new File(['code'], 'items.csv');
    const commandId = '0199b2a0-7c31-7abc-8def-000000000701';
    const result = { commandId, items: [{ id: sampleItem(1).id, code: 'ITEM-001' }] };
    const fetchImpl = answering(result);
    const api = httpItemApi(fetchImpl);

    const answer = await api.commitImport({ commandId, file, ...formats });

    expect(answer).toEqual({ ok: true, record: result });
    const [path, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = init.body as FormData;
    expect(path).toBe('/master-data/items/import');
    expect(init.headers).toBeUndefined();
    expect(body.get('payload')).toBe(JSON.stringify({ commandId, ...formats }));
    expect(body.get('file')).toMatchObject({ name: 'items.csv' });
  });

  it('#1473 checks a file at its own route', async () => {
    const preview = { rows: [], readyCount: 0, refusedCount: 0 };
    const fetchImpl = answering(preview);

    const answer = await httpItemApi(fetchImpl).previewImport({
      ...formats,
      file: new File([], 'items.xlsx'),
      fileFormat: 'xlsx',
    });

    expect(answer).toEqual({ ok: true, record: preview });
    expect(fetchImpl).toHaveBeenCalledWith('/master-data/items/import/preview', expect.anything());
  });
});
