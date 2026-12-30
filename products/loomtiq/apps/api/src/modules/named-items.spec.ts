import { Pool } from 'pg';
import { masterPartyLimits } from '@loomtiq/contracts';
import { createDatabase } from '@loomtiq/db';
import { itemLookup } from './named-items';

/** A typed database no test reaches: the fake read never uses it. */
const tx = createDatabase(new Pool({ connectionString: 'postgresql://unused@127.0.0.1:1/unused' }));

const itemRow = (id: string) => ({
  id,
  code: `C-${id}`,
  name: `Item ${id}`,
  active: true,
  itemClass: 'fabric',
});

function recordingLookup() {
  const asked: string[][] = [];
  const lookup = itemLookup((_tx, ids) => {
    asked.push([...ids]);
    return Promise.resolve(ids.map(itemRow));
  });
  return { asked, lookup };
}

describe('item lookup of the host', () => {
  it('#1795 TC3 gives an item with its class, and null for an item without one', async () => {
    const { itemClass, ...withoutClass } = itemRow('item-2');
    const lookup = itemLookup(() => Promise.resolve([itemRow('item-1'), withoutClass]));

    const found = await lookup(tx, ['item-1', 'item-2']);

    expect(found.get('item-1')?.itemClass).toBe(itemClass);
    expect(found.get('item-2')?.itemClass).toBeNull();
  });

  it('#1189 TC3 finds more items than master data answers at a time', async () => {
    const { asked, lookup } = recordingLookup();
    const ids = Array.from({ length: masterPartyLimits.lookupIdsMax + 1 }, (_, i) => `item-${i}`);

    const found = await lookup(tx, ids);

    expect([...found.keys()]).toEqual(ids);
    expect(asked.map((chunk) => chunk.length)).toEqual([masterPartyLimits.lookupIdsMax, 1]);
  });

  it('#1189 TC3 asks for an item of several lines once', async () => {
    const { asked, lookup } = recordingLookup();

    const found = await lookup(tx, ['item-1', 'item-2', 'item-1']);

    expect(asked).toEqual([['item-1', 'item-2']]);
    expect(found.get('item-1')).toEqual(itemRow('item-1'));
  });
});
