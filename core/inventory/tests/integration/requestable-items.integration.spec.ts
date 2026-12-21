import { inventoryReadLimits } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { readRequestableItems } from '../../application/read-requestable-items';
import { applyItemChange, setTrackingDimensionsCommand } from '../../index';
import { upsertItemVariantCopies } from '../../infra/item-copy-repository';
import { clerk, ports, runCommand, unitCodeOf, useFixtureDatabase } from './inventory-fixtures';
import { sampleItem, sampleVariant } from './item-copy-fixtures';
import { countingReaderOf, stockReadPorts, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const readPorts = stockReadPorts();

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function seedNamedItem(
  item: { code: string; name: string; active?: boolean; baseUnitId?: string },
  options: { unit?: string; user?: SeededUser } = {},
) {
  const user = options.user ?? clerk();
  const itemCopy = sampleItem({ ...item, baseUnitId: item.baseUnitId ?? uuidv7() });
  unitCodeOf.set(itemCopy.baseUnitId, options.unit ?? 'KGM');
  await asUser(database, user, (tx) =>
    applyItemChange({ tx, tenantId: user.tenantId, change: { item: itemCopy, variant: null } }),
  );
  return itemCopy.id;
}

async function seedThreeItems() {
  const ids = [
    await seedNamedItem({ code: 'ITEM-WOV-01', name: 'Item a' }),
    await seedNamedItem({ code: 'ITEM-CRD-02', name: 'Item 50% b' }),
    await seedNamedItem({ code: 'ITEM-BTN-03', name: 'Item c' }),
  ];
  return ids;
}

describe('INS-T02 requestable items', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('INS-T02 TC1 lists the active items in code order, each with its base unit code', async () => {
    await seedThreeItems();
    await seedNamedItem({ code: 'ITEM-OFF-04', name: 'Item d', active: false });
    await seedNamedItem({ code: 'ITEM-GRM-05', name: 'Item e' }, { unit: 'GRM' });

    const page = await readRequestableItems(readerOf(), readPorts, { pageSize: 50 });

    expect(page.rows.map((row) => [row.code, row.baseUnit])).toEqual([
      ['ITEM-BTN-03', 'KGM'],
      ['ITEM-CRD-02', 'KGM'],
      ['ITEM-GRM-05', 'GRM'],
      ['ITEM-WOV-01', 'KGM'],
    ]);
    expect(page.nextPageToken).toBeNull();
  });

  it.each([
    ['part of the code', 'wov', ['ITEM-WOV-01']],
    ['part of the code in capitals', 'WOV', ['ITEM-WOV-01']],
    ['part of the name', 'em c', ['ITEM-BTN-03']],
    ['a percent sign only where a name has one', '%', ['ITEM-CRD-02']],
    ['an underscore only where a name has one', '_', []],
    ['nothing that matches', 'zzz', []],
  ])('INS-T02 TC2 finds by %s', async (_label, search, codes) => {
    await seedThreeItems();

    const page = await readRequestableItems(readerOf(), readPorts, { search, pageSize: 50 });

    expect(page.rows.map((row) => row.code)).toEqual(codes);
  });

  it('INS-T02 TC3 gives two rows and a token, then the last row and no token', async () => {
    await seedThreeItems();

    const first = await readRequestableItems(readerOf(), readPorts, { pageSize: 2 });
    const second = await readRequestableItems(readerOf(), readPorts, {
      pageSize: 2,
      pageToken: first.nextPageToken ?? undefined,
    });

    expect(first.rows.map((row) => row.code)).toEqual(['ITEM-BTN-03', 'ITEM-CRD-02']);
    expect(first.nextPageToken).not.toBeNull();
    expect(second.rows.map((row) => row.code)).toEqual(['ITEM-WOV-01']);
    expect(second.nextPageToken).toBeNull();
  });

  it('INS-T02 TC3 pages on to the next row when two items share a code', async () => {
    const first = await seedNamedItem({ code: 'ITEM-SAME', name: 'Item a' });
    const second = await seedNamedItem({ code: 'ITEM-SAME', name: 'Item b' });

    const page = await readRequestableItems(readerOf(), readPorts, { pageSize: 1 });
    const next = await readRequestableItems(readerOf(), readPorts, {
      pageSize: 1,
      pageToken: page.nextPageToken ?? undefined,
    });

    expect([page.rows[0]?.itemId, next.rows[0]?.itemId]).toEqual([first, second].sort());
  });

  it('INS-T02 TC4 shows a caller none of another tenant items', async () => {
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    await seedNamedItem(
      { code: 'ITEM-OTHER', name: 'Item o' },
      { user: otherTenant.users.corporate },
    );
    await seedNamedItem({ code: 'ITEM-HOME', name: 'Item h' });

    const home = await readRequestableItems(readerOf(), readPorts, { pageSize: 50 });
    const stranger = await readRequestableItems(readerOf(otherTenant.users.corporate), readPorts, {
      pageSize: 50,
    });

    expect(home.rows.map((row) => row.code)).toEqual(['ITEM-HOME']);
    expect(stranger.rows.map((row) => row.code)).toEqual(['ITEM-OTHER']);
  });

  it('INS-T02 TC5 sends the same number of statements for a page of 50 as for a page of 2', async () => {
    for (let index = 0; index < 50; index += 1) {
      await seedNamedItem({ code: `ITEM-${String(index).padStart(3, '0')}`, name: 'Item a' });
    }
    const counting = countingReaderOf(database, clerk());
    try {
      await readRequestableItems(counting.reader, readPorts, { pageSize: 2 });
      const small = counting.statements();
      await readRequestableItems(counting.reader, readPorts, { pageSize: 50 });
      expect(counting.statements() - small).toBe(small);
    } finally {
      await counting.end();
    }
  });

  it('INS-T02 TC1 names the item and the unit id when a base unit has no code', async () => {
    const baseUnitId = uuidv7();
    await seedNamedItem({ code: 'ITEM-NOUNIT', name: 'Item a', baseUnitId });
    unitCodeOf.delete(baseUnitId);

    await expect(
      readRequestableItems(readerOf(), { unitCodes: ports.unitCodes }, {}),
    ).rejects.toThrow(`Item ITEM-NOUNIT has base unit ${baseUnitId} with no unit code.`);
  });
});

describe('FGD-T20 requestable items with variants and tracking', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  async function seedVariant(itemId: string, overrides: Parameters<typeof sampleVariant>[1]) {
    const user = clerk();
    const item = sampleItem({ id: itemId });
    await asUser(database, user, (tx) =>
      applyItemChange({
        tx,
        tenantId: user.tenantId,
        change: { item, variant: sampleVariant(itemId, overrides) },
      }),
    );
  }

  it('FGD-T20 TC1 gives both active variants and a handling-unit-tracked flag', async () => {
    const itemId = await seedNamedItem({ code: 'ITEM-A', name: 'Item a' });
    await seedVariant(itemId, { code: 'S-RED', label: 'Small red' });
    await seedVariant(itemId, { code: 'M-RED', label: 'Medium red' });
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      lotTracked: false,
      expiryRequired: false,
      handlingUnitTracked: true,
    });

    const page = await readRequestableItems(readerOf(), readPorts, { pageSize: 50 });

    expect(page.rows[0]?.handlingUnitTracked).toBe(true);
    expect(page.rows[0]?.variants?.map((variant) => [variant.code, variant.label])).toEqual([
      ['M-RED', 'Medium red'],
      ['S-RED', 'Small red'],
    ]);
  });

  it('FGD-T20 TC2 gives an empty list for an item with no variants and leaves out an inactive one', async () => {
    await seedNamedItem({ code: 'ITEM-BARE', name: 'Item b' });
    const itemId = await seedNamedItem({ code: 'ITEM-VAR', name: 'Item v' });
    await seedVariant(itemId, { code: 'S-RED', label: 'Small red' });
    await seedVariant(itemId, { code: 'L-RED', label: 'Large red', active: false });

    const page = await readRequestableItems(readerOf(), readPorts, { pageSize: 50 });

    expect(page.rows.map((row) => [row.code, row.handlingUnitTracked])).toEqual([
      ['ITEM-BARE', false],
      ['ITEM-VAR', false],
    ]);
    expect(page.rows[0]?.variants).toEqual([]);
    expect(page.rows[1]?.variants?.map((variant) => variant.code)).toEqual(['S-RED']);
  });

  it('FGD-T20 TC3 sends the same number of statements for 1 item as for 40', async () => {
    for (let index = 0; index < 40; index += 1) {
      const itemId = await seedNamedItem({
        code: `ITEM-${String(index).padStart(3, '0')}`,
        name: 'Item a',
      });
      await seedVariant(itemId, { code: `V-${index}`, label: 'Variant' });
    }
    const counting = countingReaderOf(database, clerk());
    try {
      await readRequestableItems(counting.reader, readPorts, { pageSize: 1 });
      const one = counting.statements();
      await readRequestableItems(counting.reader, readPorts, { pageSize: 40 });
      expect(counting.statements() - one).toBe(one);
    } finally {
      await counting.end();
    }
  });

  it('FGD-T20 lists an item at the variant limit, and leaves the list out above it without failing the page', async () => {
    const limit = inventoryReadLimits.pageSizeMax;
    const atLimit = await seedNamedItem({ code: 'ITEM-A', name: 'Item a' });
    const aboveLimit = await seedNamedItem({ code: 'ITEM-B', name: 'Item b' });
    const variantsOf = (itemId: string, count: number) =>
      Array.from({ length: count }, (_, index) => sampleVariant(itemId, { code: `V-${index}` }));
    const user = clerk();
    await asUser(database, user, async (tx) => {
      await upsertItemVariantCopies(tx, user.tenantId, variantsOf(atLimit, limit));
      await upsertItemVariantCopies(tx, user.tenantId, variantsOf(aboveLimit, limit + 1));
    });

    const page = await readRequestableItems(readerOf(), readPorts, { pageSize: 50 });

    expect(page.rows.map((row) => [row.code, row.variants?.length])).toEqual([
      ['ITEM-A', limit],
      ['ITEM-B', undefined],
    ]);
    expect(page.rows[1]?.handlingUnitTracked).toBe(false);
  });

  it('FGD-T20 TC5 finds items by part of the code or name in any case, with their variants', async () => {
    const itemId = await seedNamedItem({ code: 'ITEM-SHIRT', name: 'Item a' });
    await seedVariant(itemId, { code: 'S-RED', label: 'Small red' });
    await seedNamedItem({ code: 'ITEM-OTHER', name: 'Plain item' });

    const byCode = await readRequestableItems(readerOf(), readPorts, {
      search: 'shi',
      pageSize: 50,
    });
    const byName = await readRequestableItems(readerOf(), readPorts, {
      search: 'PLAIN',
      pageSize: 50,
    });

    expect(byCode.rows.map((row) => [row.code, row.variants?.length])).toEqual([['ITEM-SHIRT', 1]]);
    expect(byName.rows.map((row) => row.code)).toEqual(['ITEM-OTHER']);
  });
});
