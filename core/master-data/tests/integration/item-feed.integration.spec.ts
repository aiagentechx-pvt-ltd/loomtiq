import { vi } from 'vitest';
import {
  createItem,
  createItemVariant,
  readItemFeed,
  readItemVariantFeed,
  updateItem,
} from '../../index';
import * as repository from '../../infra/item-repository';
import {
  admin,
  branchUser,
  database,
  otherAdmin,
  reader,
  UNIT_OK,
  write,
} from './helpers';

describe('master-data item feed', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('MD-T01c TC8 pages items and variants in id order including inactive rows', async () => {
    const items = [];
    for (let index = 0; index < 5; index += 1) {
      items.push(
        await createItem(write(), {
          code: `I${index}`,
          name: `Item ${index}`,
          baseUnitId: UNIT_OK,
          baseDecimals: 0,
        }),
      );
    }
    const inactive = items[2];
    if (!inactive) {
      throw new Error('expected five items');
    }
    await updateItem(write(), inactive.data.id, {
      name: inactive.data.name,
      active: false,
      version: 1,
    });
    const first = await readItemFeed(reader(), { pageSize: 2 });
    expect(first.rows).toHaveLength(2);
    expect(first.nextAfterId).toBe(first.rows[1]?.id ?? null);
    const second = await readItemFeed(reader(), {
      pageSize: 2,
      afterId: first.nextAfterId ?? undefined,
    });
    expect(second.rows).toHaveLength(2);
    expect(second.nextAfterId).toBe(second.rows[1]?.id ?? null);
    const third = await readItemFeed(reader(), {
      pageSize: 2,
      afterId: second.nextAfterId ?? undefined,
    });
    expect(third.rows).toHaveLength(1);
    expect(third.nextAfterId).toBeNull();
    const walked = [...first.rows, ...second.rows, ...third.rows].map((row) => row.id);
    expect(walked).toEqual([...walked].sort());
    expect(walked).toHaveLength(5);
    expect(walked).toContain(inactive.data.id);

    const firstItem = items[0];
    if (!firstItem) {
      throw new Error('expected a first item');
    }
    const variants = [];
    for (let index = 0; index < 7; index += 1) {
      variants.push(
        await createItemVariant(write(), {
          itemId: firstItem.data.id,
          code: `V${index}`,
          label: `Variant ${index}`,
        }),
      );
    }
    const pages = [];
    let afterId: string | undefined;
    for (;;) {
      const page = await readItemVariantFeed(reader(), {
        pageSize: 2,
        ...(afterId ? { afterId } : {}),
      });
      pages.push(page);
      if (page.nextAfterId === null) {
        break;
      }
      afterId = page.nextAfterId;
    }
    expect(pages.map((page) => page.rows.length)).toEqual([2, 2, 2, 1]);
    const variantIds = pages.flatMap((page) => page.rows.map((row) => row.id));
    expect(variantIds).toEqual([...variantIds].sort());
    expect(variantIds).toHaveLength(7);
    expect(variantIds).toEqual(variants.map((row) => row.data.id).sort());
  });

  it('MD-T01c TC9 refuses a bad query, missing view and other-tenant rows', async () => {
    await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await createItem(write(otherAdmin()), {
      code: 'OTHER',
      name: 'Other',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await expect(readItemFeed(reader(), { pageSize: 501 })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    await expect(readItemFeed(reader(), { afterId: 'not-a-uuid' })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
    await expect(readItemFeed(reader(branchUser()), {})).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(readItemFeed(reader(admin(), []), {})).rejects.toMatchObject({ code: 'AUTH-005' });
    const page = await readItemFeed(reader(), { pageSize: 50 });
    expect(page.rows.map((row) => row.code)).toEqual(['BOLT']);
  });

  it('MD-T01c TC10 makes one repository page call per feed page', async () => {
    await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const itemsSpy = vi.spyOn(repository, 'pageItems');
    const variantsSpy = vi.spyOn(repository, 'pageVariants');
    await readItemFeed(reader(), { pageSize: 10 });
    await readItemVariantFeed(reader(), { pageSize: 10 });
    expect(itemsSpy).toHaveBeenCalledTimes(1);
    expect(variantsSpy).toHaveBeenCalledTimes(1);
    itemsSpy.mockRestore();
    variantsSpy.mockRestore();
  });
});
