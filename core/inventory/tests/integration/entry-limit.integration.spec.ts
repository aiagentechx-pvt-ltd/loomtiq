import { entryDecimalsErrors, inventoryCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import type { EnteredUnits, EntryDecimals, InventoryPorts } from '../../application/ports';
import {
  issueAgainstRequestCommand,
  openStockCountCommand,
  raiseMaterialRequestCommand,
  receiveStockCommand,
  recordCountedQuantitiesCommand,
  reverseMovementCommand,
  shipCommand,
  transferCommand,
} from '../../index';
import { materialRequestLine } from '../../infra/material-request-schema';
import { movement } from '../../infra/schema';
import { allocate, raise } from './allocation-fixtures';
import { connectedDecimals, entryCommands } from './entry-commands-fixture';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  countRows,
  ports,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { BUSINESS_DATE, lineBody, stockOfTen } from './old-stock-fixtures';
import { openBody, readStoredLines, recordBody, seedStockCountSeries } from './stock-count-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const COUNT_SAVE = new Set(['inventory.stock-count.save']);
const COUNT_EDIT = new Set(['inventory.stock-count.edit']);
const WITH_ISSUE = new Set(['inventory.issue-production.save']);
const FINE_VALUE = '1.235';

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
});

const connectedPorts = (mapped: Readonly<Record<string, number>>) => ({
  ...ports,
  entryDecimals: connectedDecimals(mapped),
});

const twoDecimals = connectedPorts({ KGM: 2 });

const tooFine = (field: string) => ({
  refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
  fields: [{ field, message: expect.stringContaining(`${FINE_VALUE} KGM, at most 2 decimals)`) }],
});

const notMapped = (field: string, unit: string) => ({
  refusalCode: entryDecimalsErrors.unitNotMapped.code,
  fields: [{ field, message: expect.stringContaining(`(${unit})`) }],
});

const transferOf = (
  stock: { readonly keyId: string; readonly other: string },
  quantity: { value: string; unit: string },
  at: InventoryPorts,
) =>
  runCommand(
    transferCommand({ branchId: branchId(), ports: at }),
    lineBody([{ stockKeyId: stock.keyId, quantity, toLocationId: stock.other }]),
  );

/** A key of 1.235 kg, received before its branch was connected. */
async function oldFineStock() {
  const itemId = await seedItem({ unit: 'KGM' });
  const storage = await seedLocation('storage');
  const other = await seedLocation('storage');
  const { data: received } = await receiveStockAt(itemId, storage, qty(FINE_VALUE, 'KGM'));
  const keyId = received.lines[0]?.toStockKeyId ?? '';
  return { itemId, storage, other, keyId, movementId: received.movementId };
}

describe('a quantity entered in a branch connected to an external system', () => {
  it.each(entryCommands)(
    '#1293 TC1 refuses 1.235 where 2 decimals are kept on $name',
    async ({ field, run }) => {
      const stock = await stockOfTen('KGM');
      const movementsBefore = await countRows(movement);

      await expect(
        run(stock, { quantity: qty(FINE_VALUE, 'KGM'), ports: twoDecimals }),
      ).rejects.toMatchObject(tooFine(field));

      expect(await countRows(movement)).toBe(movementsBefore);
    },
  );

  it.each(entryCommands)(
    '#1293 TC2 refuses a unit that is not mapped on $name',
    async ({ field, run }) => {
      const stock = await stockOfTen('KGM');

      await expect(
        run(stock, { quantity: qty('1', 'KGM'), ports: connectedPorts({}) }),
      ).rejects.toMatchObject(notMapped(field, 'KGM'));
    },
  );

  it('#1293 TC1 posts 1.23 and 1.230', async () => {
    const stock = await stockOfTen('KGM');

    await transferOf(stock, qty('1.23', 'KGM'), twoDecimals);
    await transferOf(stock, qty('1.230', 'KGM'), twoDecimals);

    expect(await balanceOf(stock.keyId)).toBe('7.540000');
  });

  it('#1293 TC1 names the second line when the first fits', async () => {
    const stock = await stockOfTen('KGM');
    const lineOf = (value: string) => ({
      stockKeyId: stock.keyId,
      quantity: qty(value, 'KGM'),
      toLocationId: stock.other,
    });

    await expect(
      runCommand(
        transferCommand({ branchId: branchId(), ports: twoDecimals }),
        lineBody([lineOf('1.23'), lineOf(FINE_VALUE)]),
      ),
    ).rejects.toMatchObject(tooFine('lines.1.quantity'));
  });

  it('#1293 TC1 and TC2 refuse a material request line, which decides what is issued', async () => {
    await seedMaterialRequestSeries();
    const itemId = await seedItem({ unit: 'KGM' });
    const floor = await seedLocation('production');
    const requestOf = (quantity: { value: string; unit: string }, at: InventoryPorts) =>
      runCommand(raiseMaterialRequestCommand({ branchId: branchId(), ports: at }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        neededBy: BUSINESS_DATE,
        toLocationId: floor,
        lines: [{ itemId, variantId: null, quantity }],
      });

    await expect(requestOf(qty(FINE_VALUE, 'KGM'), twoDecimals)).rejects.toMatchObject(
      tooFine('lines.0.quantity'),
    );
    await expect(requestOf(qty('1', 'KGM'), connectedPorts({}))).rejects.toMatchObject(
      notMapped('lines.0.quantity', 'KGM'),
    );
    await expect(
      requestOf(qty('1235', 'GRM'), connectedPorts({ GRM: 0, KGM: 2 })),
    ).rejects.toMatchObject(tooFine('lines.0.quantity'));
  });

  it('#1293 TC1 and TC2 refuse part of a hold and an unmapped unit issued against a request, and let the whole hold go', async () => {
    await seedMaterialRequestSeries();
    const stock = await stockOfTen('KGM');
    const raised = await raise([{ itemId: stock.itemId, value: '2.345' }]);
    const [reservationId = ''] = await allocate(raised.lineIds);
    const issue = async (value: string, at: InventoryPorts = twoDecimals) =>
      executeCommand(
        await callerOf(clerk(), WITH_ISSUE),
        issueAgainstRequestCommand({ branchId: branchId(), ports: at }),
        lineBody([{ reservationId, quantity: qty(value, 'KGM') }], {
          materialRequestId: raised.requestId,
        }),
      );

    await expect(issue(FINE_VALUE)).rejects.toMatchObject(tooFine('lines.0.quantity'));
    await expect(issue('2.345', connectedPorts({}))).rejects.toMatchObject(
      notMapped('lines.0.quantity', 'KGM'),
    );
    await issue('2.345');

    expect(await balanceOf(stock.keyId)).toBe('7.655000');
  });
});

describe('a quantity converted to the base unit in a connected branch', () => {
  it('#1293 TC8 refuses 1235 g of an item kept in kilograms with 2 decimals', async () => {
    const stock = await stockOfTen('KGM');
    const grams = qty('1235', 'GRM');

    await expect(
      transferOf(stock, grams, connectedPorts({ GRM: 0, KGM: 2 })),
    ).rejects.toMatchObject(tooFine('lines.0.quantity'));
    await expect(transferOf(stock, grams, connectedPorts({ GRM: 0 }))).rejects.toMatchObject(
      notMapped('lines.0.quantity', 'KGM'),
    );
    await transferOf(stock, qty('1230', 'GRM'), connectedPorts({ GRM: 0, KGM: 2 }));

    expect(await balanceOf(stock.keyId)).toBe('8.770000');
  });

  it('#1293 TC8 judges the entered quantity before it converts it', async () => {
    const dozens = await stockOfTen('DZN');

    await expect(
      transferOf(dozens, qty('10.5', 'H87'), connectedPorts({ DZN: 6, H87: 0 })),
    ).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
      fields: [{ message: expect.stringContaining('10.5 H87, at most 0 decimals') }],
    });
    await expect(
      transferOf(dozens, qty('1', 'PCS'), connectedPorts({ DZN: 6 })),
    ).rejects.toMatchObject(notMapped('lines.0.quantity', 'PCS'));
  });

  it('#1293 TC8 takes the whole rest of an old balance in grams', async () => {
    const stock = await oldFineStock();

    await transferOf(stock, qty('1235', 'GRM'), connectedPorts({ GRM: 0, KGM: 2 }));

    expect(await balanceOf(stock.keyId)).toBe('0.000000');
  });
});

describe('a branch without a connection', () => {
  it('#1293 TC3 posts 1.235 and does not judge the converted quantity', async () => {
    const stock = await stockOfTen('KGM');
    const unitListPorts = {
      ...ports,
      entryDecimals: async (_tx: unknown, { unitCodes }: EnteredUnits) =>
        new Map<string, EntryDecimals>(
          unitCodes.map((code) => [code, { kind: 'unit_list', decimals: code === 'KGM' ? 3 : 1 }]),
        ),
    };

    await transferOf(stock, qty(FINE_VALUE, 'KGM'), unitListPorts);
    await transferOf(stock, qty('1235.5', 'GRM'), unitListPorts);

    expect(await balanceOf(stock.keyId)).toBe('7.529500');
  });
});

describe('old stock finer than the limit of a connected branch', () => {
  it('#1293 TC4 is moved whole', async () => {
    const stock = await oldFineStock();

    await transferOf(stock, qty(FINE_VALUE, 'KGM'), twoDecimals);

    expect(await balanceOf(stock.keyId)).toBe('0.000000');
  });

  it('#1293 TC2 and TC4 is counted, but not while its unit is not mapped', async () => {
    const stock = await oldFineStock();
    await seedStockCountSeries(database);
    const { data: opened } = await executeCommand(
      await callerOf(clerk(), COUNT_SAVE),
      openStockCountCommand({ branchId: branchId(), ports: twoDecimals }),
      openBody([stock.storage]),
    );
    const [line] = await readStoredLines(database, opened.stockCountId);
    const record = async (value: string, at: InventoryPorts = twoDecimals) =>
      executeCommand(
        await callerOf(clerk(), COUNT_EDIT),
        recordCountedQuantitiesCommand({ branchId: branchId(), ports: at }),
        recordBody(opened.stockCountId, [
          { countLineId: line?.id ?? '', counted: qty(value, 'KGM') },
        ]),
      );

    await expect(record('1.234')).rejects.toMatchObject({
      refusalCode: inventoryCommandErrors.quantityTooPrecise.code,
    });
    await expect(record(FINE_VALUE, connectedPorts({}))).rejects.toMatchObject(
      notMapped('lines.0.quantity', 'KGM'),
    );
    await record(FINE_VALUE);

    const [counted] = await readStoredLines(database, opened.stockCountId);
    expect(counted?.countedBase).toBe('1.235000');
  });

  it('#1293 TC4 is reversed', async () => {
    const stock = await oldFineStock();

    await runCommand(reverseMovementCommand({ branchId: branchId(), ports: twoDecimals }), {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      reasonCode: 'correction',
      movementId: stock.movementId,
    });

    expect(await balanceOf(stock.keyId)).toBe('0.000000');
  });

  it('#1293 TC2 stays where it is while its unit is not mapped', async () => {
    const stock = await oldFineStock();

    await expect(
      transferOf(stock, qty(FINE_VALUE, 'KGM'), connectedPorts({})),
    ).rejects.toMatchObject(notMapped('lines.0.quantity', 'KGM'));
  });

  it('ships a quantity its caller already checked', async () => {
    const stock = await stockOfTen('KGM');

    await runCommand(
      shipCommand({ branchId: branchId(), ports: twoDecimals, quantitiesAlreadyChecked: true }),
      lineBody([{ stockKeyId: stock.keyId, quantity: qty(FINE_VALUE, 'KGM') }], {
        sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DN-1293' },
      }),
    );

    expect(await balanceOf(stock.keyId)).toBe('8.765000');
  });
});

describe('a material request whose quantities the caller already checked', () => {
  const alreadyChecked = () =>
    raiseMaterialRequestCommand({
      branchId: branchId(),
      ports: twoDecimals,
      quantitiesAlreadyChecked: true,
    });

  const requestOf = (itemId: string, toLocationId: string) => ({
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    neededBy: BUSINESS_DATE,
    toLocationId,
    lines: [{ itemId, variantId: null, quantity: qty(FINE_VALUE, 'KGM') }],
  });

  it('#1680 TC1 is stored at a quantity finer than a person may enter', async () => {
    await seedMaterialRequestSeries();
    const itemId = await seedItem({ unit: 'KGM' });

    await runCommand(alreadyChecked(), requestOf(itemId, await seedLocation('production')));

    const lines = await asUser(database, clerk(), (tx) => tx.select().from(materialRequestLine));
    expect(lines).toMatchObject([
      { requestedQuantityValue: '1.235000', requestedBase: '1.235000' },
    ]);
  });

  it('#1680 TC1 is still refused for an item that does not exist', async () => {
    await expect(
      runCommand(alreadyChecked(), requestOf(uuidv7(), await seedLocation('production'))),
    ).rejects.toMatchObject({ fields: [{ field: 'lines.0.itemId' }] });
  });
});

describe('a limit that cannot be read', () => {
  it.each([
    {
      name: 'the read fails',
      entryDecimals: () => Promise.reject(new Error('the limits are down')),
      message: 'the limits are down',
    },
    {
      name: 'a unit is left out of the answer',
      entryDecimals: () => Promise.resolve(new Map<string, EntryDecimals>()),
      message: 'The entry decimals of unit KGM were asked for and not answered.',
    },
  ])('#1293 TC5 posts nothing when $name', async ({ entryDecimals, message }) => {
    const itemId = await seedItem({ unit: 'KGM' });
    const storage = await seedLocation('storage');

    await expect(
      runCommand(
        receiveStockCommand({ branchId: branchId(), ports: { ...ports, entryDecimals } }),
        lineBody([{ itemId, variantId: null, quantity: qty('1', 'KGM'), toLocationId: storage }], {
          sourceDocument: null,
        }),
      ),
    ).rejects.toThrow(message);

    expect(await countRows(movement)).toBe(0);
  });
});
