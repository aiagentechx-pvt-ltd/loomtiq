import { masterPartyLimits } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { itemLookup } from './named-items';

const NO_DATABASE = {} as AppDatabase;

const itemRow = (id: string) => ({ id, code: `C-${id}`, name: `Item ${id}`, active: true });

function recordingLookup() {
  const asked: string[][] = [];
  const lookup = itemLookup((_tx, ids) => {
    asked.push([...ids]);
    return Promise.resolve(ids.map(itemRow));
  });
  return { asked, lookup };
}

describe('item lookup of the host', () => {
  it('#1189 TC3 finds more items than master data answers at a time', async () => {
    const { asked, lookup } = recordingLookup();
    const ids = Array.from({ length: masterPartyLimits.lookupIdsMax + 1 }, (_, i) => `item-${i}`);

    const found = await lookup(NO_DATABASE, ids);

    expect([...found.keys()]).toEqual(ids);
    expect(asked.map((chunk) => chunk.length)).toEqual([masterPartyLimits.lookupIdsMax, 1]);
  });

  it('#1189 TC3 asks for an item of several lines once', async () => {
    const { asked, lookup } = recordingLookup();

    const found = await lookup(NO_DATABASE, ['item-1', 'item-2', 'item-1']);

    expect(asked).toEqual([['item-1', 'item-2']]);
    expect(found.get('item-1')).toEqual(itemRow('item-1'));
  });
});
