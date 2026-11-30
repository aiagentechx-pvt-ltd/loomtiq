import { itemMasterMessages, itemSchema, type ItemChange } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import {
  createItem,
  ItemChangeListeners,
  updateItem,
  type ItemChangeListener,
} from '../../index';
import { findItem } from '../../infra/item-repository';
import {
  admin,
  ALL,
  branchUser,
  countItems,
  database,
  historyFor,
  otherAdmin,
  scoped,
  UNIT_BAD,
  UNIT_OK,
  write,
} from './helpers';

describe('master-data item commands', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('MD-T01b TC1 creates an item, audits it and returns the contract shape', async () => {
    const created = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    expect(itemSchema.parse(created.data)).toMatchObject({
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
      roundMode: 'half-up',
      active: true,
      version: 1,
    });
    const history = await historyFor(admin(), 'item', created.data.id);
    expect(history.map((entry) => entry.fieldName)).toEqual(
      expect.arrayContaining([
        'code',
        'name',
        'base_unit_id',
        'base_decimals',
        'round_mode',
        'active',
        'write_outcome',
      ]),
    );
  });

  it('MD-T01b TC2 refuses a case-only code clash and allows the same code in another tenant', async () => {
    await createItem(write(), {
      code: 'Bolt',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await expect(
      createItem(write(), {
        code: 'bolt',
        name: 'Again',
        baseUnitId: UNIT_OK,
        baseDecimals: 0,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'code', message: itemMasterMessages.itemCodeTaken }],
    });
    await createItem(write(otherAdmin()), {
      code: 'Bolt',
      name: 'Other tenant bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
  });

  it('MD-T01b TC3 refuses an inactive or unknown base unit and stores nothing', async () => {
    await expect(
      createItem(write(), {
        code: 'LABEL',
        name: 'Label',
        baseUnitId: UNIT_BAD,
        baseDecimals: 0,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'baseUnitId', message: itemMasterMessages.unitNotFound }],
    });
    expect(await countItems(admin())).toBe(0);
  });

  it('MD-T01b TC4 refuses an invalid body and stores nothing', async () => {
    await expect(
      createItem(write(), {
        code: 'X',
        name: '   ',
        baseUnitId: UNIT_OK,
        baseDecimals: 9,
      }),
    ).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: expect.arrayContaining([
        expect.objectContaining({ field: 'name' }),
        expect.objectContaining({ field: 'baseDecimals' }),
      ]),
    });
    expect(await countItems(admin())).toBe(0);
  });

  it('MD-T01b TC5 renames and deactivates with the current version', async () => {
    const created = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const updated = await updateItem(write(), created.data.id, {
      name: 'Hex bolt',
      active: false,
      version: 1,
    });
    expect(updated.data).toMatchObject({
      name: 'Hex bolt',
      active: false,
      version: 2,
      code: 'BOLT',
      baseUnitId: UNIT_OK,
    });
    const history = await historyFor(admin(), 'item', created.data.id);
    expect(
      history.some(
        (entry) =>
          entry.fieldName === 'name' && entry.before === 'Bolt' && entry.after === 'Hex bolt',
      ),
    ).toBe(true);
    expect(
      history.some(
        (entry) => entry.fieldName === 'active' && entry.before === true && entry.after === false,
      ),
    ).toBe(true);
  });

  it('MD-T01b TC6 refuses a stale version with WRITE-003 and an unknown id with WRITE-002', async () => {
    const created = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    await updateItem(write(), created.data.id, {
      name: 'Hex bolt',
      active: true,
      version: 1,
    });
    await expect(
      updateItem(write(), created.data.id, {
        name: 'Stale',
        active: true,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'WRITE-003' });
    const stored = await scoped(admin(), (tx) => findItem(tx, created.data.id));
    expect(stored).toMatchObject({ name: 'Hex bolt', version: 2 });
    await expect(
      updateItem(write(), uuidv7(), { name: 'Missing', active: true, version: 1 }),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
  });

  it('MD-T01b TC7 ignores code, base unit, decimals and round mode on update', async () => {
    const created = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 2,
      roundMode: 'half-even',
    });
    const updated = await updateItem(write(), created.data.id, {
      name: 'Bolt renamed',
      active: true,
      version: 1,
      code: 'OTHER',
      baseUnitId: UNIT_BAD,
      baseDecimals: 0,
      roundMode: 'half-up',
    });
    expect(updated.data).toMatchObject({
      code: 'BOLT',
      baseUnitId: UNIT_OK,
      baseDecimals: 2,
      roundMode: 'half-even',
      name: 'Bolt renamed',
      version: 2,
    });
  });

  it('MD-T01b TC8 refuses missing item keys and a branch assignment', async () => {
    await expect(
      createItem(write(admin(), ['master-data.item.view']), {
        code: 'BOLT',
        name: 'Bolt',
        baseUnitId: UNIT_OK,
        baseDecimals: 0,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      updateItem(write(admin(), ['master-data.item.view']), uuidv7(), {
        name: 'X',
        active: true,
        version: 1,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    await expect(
      createItem(write(branchUser()), {
        code: 'BOLT',
        name: 'Bolt',
        baseUnitId: UNIT_OK,
        baseDecimals: 0,
      }),
    ).rejects.toMatchObject({ code: 'AUTH-005' });
    expect(await countItems(admin())).toBe(0);
  });

  it('MD-T01b TC10 notifies listeners inside the write before commit', async () => {
    const seen: ItemChange[] = [];
    const listener: ItemChangeListener = async ({ tx, tenantId, change }) => {
      expect(tenantId).toBe(admin().tenantId);
      const inside = await findItem(tx, change.item.id);
      expect(inside).toMatchObject({
        id: change.item.id,
        name: change.item.name,
        version: change.item.version,
      });
      const outside = await scoped(admin(), (outer) => findItem(outer, change.item.id));
      const outsideMatches =
        outside?.name === change.item.name && outside.version === change.item.version;
      expect(outsideMatches).toBe(false);
      seen.push(change);
    };
    const listeners = new ItemChangeListeners();
    listeners.register(listener);

    const created = await createItem(write(admin(), ALL, listeners), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const updated = await updateItem(write(admin(), ALL, listeners), created.data.id, {
      name: 'Hex bolt',
      active: true,
      version: 1,
    });
    expect(seen).toHaveLength(2);
    expect(seen[0]).toEqual({ item: created.data, variant: null });
    expect(seen[1]).toEqual({ item: updated.data, variant: null });
  });

  it('MD-T01b TC11 rolls back when a listener throws', async () => {
    const listeners = new ItemChangeListeners();
    listeners.register(async () => {
      throw new Error('copy failed');
    });

    await expect(
      createItem(write(admin(), ALL, listeners), {
        code: 'BOLT',
        name: 'Bolt',
        baseUnitId: UNIT_OK,
        baseDecimals: 0,
      }),
    ).rejects.toThrow('copy failed');
    expect(await countItems(admin())).toBe(0);

    const created = await createItem(write(), {
      code: 'BOLT',
      name: 'Bolt',
      baseUnitId: UNIT_OK,
      baseDecimals: 0,
    });
    const historyBefore = await historyFor(admin(), 'item', created.data.id);
    await expect(
      updateItem(write(admin(), ALL, listeners), created.data.id, {
        name: 'Hex bolt',
        active: false,
        version: 1,
      }),
    ).rejects.toThrow('copy failed');
    const stored = await scoped(admin(), (tx) => findItem(tx, created.data.id));
    expect(stored).toMatchObject({ name: 'Bolt', active: true, version: 1 });
    expect(await historyFor(admin(), 'item', created.data.id)).toEqual(historyBefore);
  });
});
