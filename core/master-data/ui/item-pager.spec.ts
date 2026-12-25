import { ItemPager, type ItemFilter } from './item-pager';
import { sampleDefinitions, sampleItem } from './item-sample';
import { MemoryItemApi } from './memory-item-api';

const filter: ItemFilter = {
  status: 'active',
  search: '',
  itemClass: null,
  incomplete: false,
  pageSize: 2,
};

function pagerOver(itemCount: number) {
  const items = Array.from({ length: itemCount }, (_, index) => sampleItem(index + 1));
  const api = new MemoryItemApi(items, sampleDefinitions);
  const list = vi.spyOn(api, 'list');
  return { pager: new ItemPager(api), list };
}

const codesOf = ({ rows }: { rows: readonly { code: string }[] }) => rows.map(({ code }) => code);

describe('pages of the item list', () => {
  it('#1470 TC3 reads the next page after the last code of the page before', async () => {
    const { pager, list } = pagerOver(5);
    await pager.read(filter, 1);

    expect(codesOf(await pager.read(filter, 2))).toEqual(['ITEM-003', 'ITEM-004']);
    expect(list).toHaveBeenCalledTimes(2);
  });

  it('#1470 TC3 reads the pages between when a page is asked for before they answered', async () => {
    const { pager } = pagerOver(5);

    const [, , third] = await Promise.all([1, 2, 3].map((page) => pager.read(filter, page)));

    expect(third && codesOf(third)).toEqual(['ITEM-005']);
  });

  it('#1470 TC3 does not use the last code of another filter', async () => {
    const { pager } = pagerOver(5);
    await pager.read(filter, 1);

    const found = await pager.read({ ...filter, search: 'ITEM-00', pageSize: 1 }, 2);

    expect(codesOf(found)).toEqual(['ITEM-002']);
  });

  it('#1470 TC3 has no rows on a page past the end', async () => {
    const { pager } = pagerOver(3);

    expect(codesOf(await pager.read(filter, 3))).toEqual([]);
  });
});
