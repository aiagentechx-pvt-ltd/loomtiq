import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { createItem, ItemChangeListeners, type ItemDefinitionTopics } from '../../index';
import { commitItemImport, type ItemImportWriter } from '../../application/item-import-commit';
import { readItemDetails } from '../../application/lookups';
import { itemClass, newItem } from './attribute-fixtures';
import {
  admin,
  ALL,
  branchUser,
  countItems,
  database,
  historyFor,
  scoped,
  UNIT_OK,
  write,
} from './helpers';
import {
  csvBytes,
  csvUpload,
  importDefinitions,
  typedCsvBytes,
  unitsByCodesOf,
} from './item-import-fixtures';

const THREE_ROWS = ['A-1,One,KG,3,class_a,x', 'B-1,Two,KG,0,,', 'C-1,Three,KG,0,,y'];

interface CommitChanges {
  commandId?: string;
  user?: SeededUser;
  granted?: readonly string[];
  listeners?: ItemChangeListeners;
  definitions?: ItemDefinitionTopics;
  toBytes?: typeof csvBytes;
  upload?: typeof csvUpload;
}

function commit(lines: readonly string[], changes: CommitChanges = {}) {
  const { commandId = uuidv7(), user = admin(), granted = ALL, listeners } = changes;
  const { definitions = importDefinitions, toBytes = csvBytes, upload = csvUpload } = changes;
  const writer: ItemImportWriter = {
    ...write(user, granted, listeners),
    definitions,
    unitsByCodes: unitsByCodesOf(),
  };
  return commitItemImport(writer, {
    payload: { ...upload, commandId },
    fileBytes: toBytes(...lines),
  });
}

describe('item import commit', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1468 TC1 creates every item with its class and values, audited, and tells the listeners', async () => {
    const told: string[] = [];
    const listeners = new ItemChangeListeners();
    listeners.register(({ change }) => {
      told.push(change.item.code);
      return Promise.resolve();
    });

    const { items } = await commit(THREE_ROWS, { listeners });

    expect(items.map(({ code }) => code)).toEqual(['A-1', 'B-1', 'C-1']);
    expect(told).toEqual(['A-1', 'B-1', 'C-1']);
    const ids = items.map(({ id }) => id);
    const saved = await scoped(admin(), (tx) => readItemDetails(tx, ids));
    expect(saved).toHaveLength(3);
    expect(saved.find(({ code }) => code === 'A-1')).toMatchObject({
      baseUnitId: UNIT_OK,
      baseDecimals: 3,
      itemClass: 'class_a',
      attributes: [{ code: 'attr_item', value: 'x' }],
    });
    const histories = await Promise.all(ids.map((id) => historyFor(admin(), 'item', id)));
    const codesInHistory = histories.map((history) =>
      history.filter(({ fieldName }) => fieldName === 'code').map(({ after }) => after),
    );
    expect(codesInHistory).toEqual([['A-1'], ['B-1'], ['C-1']]);
  });

  it('#1468 TC1 saves a decimal in its unit and a yes or no value, and audits both', async () => {
    const { items } = await commit(['A-1,One,KG,0,class_a,x,1.250,TRUE'], {
      toBytes: typedCsvBytes,
    });
    const itemId = items[0]?.id ?? '';

    const [saved] = await scoped(admin(), (tx) => readItemDetails(tx, [itemId]));
    expect(saved?.attributes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'attr_weight', value: '1.25', unit: 'KGM' }),
        expect.objectContaining({ code: 'attr_flag', value: true }),
      ]),
    );
    const history = await historyFor(admin(), 'item', itemId);
    const audited = new Map(history.map(({ fieldName, after }) => [fieldName, after]));
    expect(audited.get('item_class')).toBe('class_a');
    expect(audited.get('attribute_attr_weight')).toBe('1.25 KGM');
    expect(audited.get('attribute_attr_flag')).toBe(true);
  });

  it('#1468 TC1 saves a number written with a comma when the upload says so', async () => {
    const { items } = await commit(['A-1,One,KG,0,class_a,x,"1,250",'], {
      toBytes: typedCsvBytes,
      upload: { ...csvUpload, decimalSeparator: ',' },
    });

    const [saved] = await scoped(admin(), (tx) => readItemDetails(tx, [items[0]?.id ?? '']));
    expect(saved?.attributes).toContainEqual(
      expect.objectContaining({ code: 'attr_weight', value: '1.25', unit: 'KGM' }),
    );
  });

  it('#1468 TC1 writes nothing when a listener fails on a later item', async () => {
    const listeners = new ItemChangeListeners();
    listeners.register(({ change }) =>
      change.item.code === 'C-1'
        ? Promise.reject(new Error('The copy failed.'))
        : Promise.resolve(),
    );

    await expect(commit(THREE_ROWS, { listeners })).rejects.toThrow('The copy failed.');
    expect(await countItems(admin())).toBe(0);
  });

  it('#1468 TC2 refuses the whole file for one refused row, naming it', async () => {
    await expect(commit(['A-1,One,KG,0,,', 'B-1,Two,LTR,0,,'])).rejects.toMatchObject({
      refusalCode: 'item_rows_refused',
      fields: [{ field: 'rows.3', message: expect.stringContaining('base_unit') }],
    });
    expect(await countItems(admin())).toBe(0);
  });

  it('#1468 TC3 answers the same command with the stored result', async () => {
    const commandId = uuidv7();

    const first = await commit(THREE_ROWS, { commandId });

    expect(await commit(THREE_ROWS, { commandId })).toEqual(first);
    expect(await countItems(admin())).toBe(3);
  });

  it('#1468 TC3 answers a repeated command although the pack now asks for more', async () => {
    const commandId = uuidv7();
    const rows = ['A-1,One,KG,0,class_a,x'];
    const first = await commit(rows, { commandId });
    const stricter = {
      ...importDefinitions,
      classes: [itemClass('class_a', 'attr_item', 'attr_flag')],
    };

    expect(await commit(rows, { commandId, definitions: stricter })).toEqual(first);
  });

  it('#1468 TC3 refuses another file under the same command id', async () => {
    const commandId = uuidv7();
    await commit(THREE_ROWS, { commandId });

    await expect(commit(['D-1,Four,KG,0,,'], { commandId })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('#1468 TC3 refuses a file that differs only in an unreadable cell under the same command id', async () => {
    const commandId = uuidv7();
    await commit(['A-1,One,KG,0,class_a,x,,'], { commandId, toBytes: typedCsvBytes });

    await expect(
      commit(['A-1,One,KG,0,class_a,x,1e3,'], { commandId, toBytes: typedCsvBytes }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('#1468 TC3 names every row as existing when the file comes under a new command id', async () => {
    await commit(THREE_ROWS);

    await expect(commit(THREE_ROWS)).rejects.toMatchObject({
      refusalCode: 'item_rows_refused',
      fields: [{ field: 'rows.2' }, { field: 'rows.3' }, { field: 'rows.4' }],
    });
    expect(await countItems(admin())).toBe(3);
  });

  it('#1468 TC4 saves one of two imports of one file, and tells the other what exists', async () => {
    const results = await Promise.allSettled([commit(THREE_ROWS), commit(THREE_ROWS)]);

    expect(results.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { refusalCode: 'item_rows_refused' },
    });
    expect(await countItems(admin())).toBe(3);
  });

  it('#1468 TC4 names the row when a single save takes its code after the check', async () => {
    const listeners = new ItemChangeListeners();
    let isTaken = false;
    // Runs after the file's check, before its second row is stored.
    listeners.register(async () => {
      if (!isTaken) {
        isTaken = true;
        await createItem(write(), { ...newItem, code: 'b-1' });
      }
    });

    await expect(commit(THREE_ROWS, { listeners })).rejects.toMatchObject({
      refusalCode: 'item_rows_refused',
      fields: [{ field: 'rows.3', message: 'code: Another item already has this code.' }],
    });
    expect(await countItems(admin())).toBe(1);
  });

  it('#1468 TC6 refuses a user without the right to save, and one who is not corporate', async () => {
    await expect(commit(THREE_ROWS, { granted: ['master-data.item.view'] })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(commit(THREE_ROWS, { user: branchUser() })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
  });
});
