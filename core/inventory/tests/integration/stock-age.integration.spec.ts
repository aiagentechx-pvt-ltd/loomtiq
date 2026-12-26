import { inventoryCommandLimits, stockHealthLimits, stockHealthMessages } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase, type SeededUser } from '@loomtiq/testing';
import { readIdleStock } from '../../application/read-idle-stock';
import { readStockAge } from '../../application/read-stock-age';
import {
  adjustCommand,
  changeStatusCommand,
  issueToProductionCommand,
  openingBalanceCommand,
  packCommand,
  productionReportCommand,
  putAwayHandlingUnitsCommand,
  receiveStockCommand,
  returnFromProductionCommand,
  reverseMovementCommand,
  setTrackingDimensionsCommand,
  unpackCommand,
  type InventoryReadPorts,
  type StockHealthRules,
} from '../../index';
import { factoryAt, nar, unitItem, unitPorts, unitReads } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, measuresController } from './inventory-http-fixture';
import { countingReaderOf, stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const { storedUnit } = unitReads(database);

const TODAY = '2026-12-31';
/** 1, 45 and 200 days before `TODAY`. */
const YESTERDAY = '2026-12-30';
const LAST_MONTH = '2026-11-16';
const IN_JUNE = '2026-06-14';

const rules: StockHealthRules = {
  ageBands: [
    { label: '0–30 days', firstDay: 0, lastDay: 30 },
    { label: '31–180 days', firstDay: 31, lastDay: 180 },
    { label: 'Over 180 days', firstDay: 181, lastDay: null },
  ],
  oldAfterDays: 180,
  idleDayChoices: [30, 90],
};
const portsWithRules: InventoryReadPorts = { ...stockReadPorts(), stockHealth: () => rules };

const readAge = (ports = portsWithRules, user: SeededUser = clerk()) =>
  readStockAge(stockReaderOf(database, user), ports, {
    branchId: branchId(),
    businessDate: TODAY,
  });

const readIdle = (query: unknown = {}, ports = portsWithRules) =>
  readIdleStock(stockReaderOf(database, clerk()), ports, {
    branchId: branchId(),
    businessDate: TODAY,
    query,
  });

/** The packages of the young, the middle and the old band. */
async function packagesInBands() {
  const { bands } = await readAge();
  return bands?.map(({ packages }) => packages);
}

/** Receives lines on a day and gives the movement and the stock keys they made. */
async function receiveOn(businessDate: string, lines: readonly Record<string, unknown>[]) {
  const posted = await runCommand(receiveStockCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate,
    sourceDocument: null,
    lines: lines.map((line) => ({ variantId: null, quantity: nar('10'), ...line })),
  });
  const { movementId, lines: received } = posted.data;
  return { movementId, keyIds: received.map(({ toStockKeyId }) => toStockKeyId) };
}

const carton = (code: string) => ({ code, typeKey: 'type_carton', parent: null });

/** Moves a whole carton to a storage place. */
async function putAwayOn(businessDate: string, code: string, toLocationId: string) {
  const { id: handlingUnitId } = await storedUnit(code);
  return runCommand(putAwayHandlingUnitsCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate,
    lines: [{ handlingUnitId, toLocationId }],
  });
}

const PACKER = new Set(['inventory.pack.save', 'inventory.unpack.save']);

async function lotItem() {
  const itemId = await seedItem({ unit: 'NAR' });
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
  });
  return itemId;
}

/** Takes all ten pieces of a stock key out of its carton, and gives the loose key. */
async function unpackOn(businessDate: string, stockKeyId: string | undefined) {
  const body = {
    commandId: uuidv7(),
    businessDate,
    lines: [{ stockKeyId, quantity: nar('10') }],
  };
  const unpacked = await runCommand(unpackCommand(factoryAt()), body, PACKER);
  return unpacked.data.lines[0]?.toStockKeyId;
}

const reverseOn = (businessDate: string, movementId: string) =>
  runCommand(reverseMovementCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate,
    reasonCode: 'correction',
    movementId,
  });

const adjustOn = (businessDate: string, stockKeyId: string | undefined, pieces: string) =>
  runCommand(adjustCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate,
    reasonCode: 'count_variance',
    lines: [{ stockKeyId, quantity: nar(pieces) }],
  });

describe('stock age and idle stock', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#1785 TC1 counts age from the first receipt', async () => {
    const [dock, bin] = [await seedLocation('receiving'), await seedLocation('storage')];
    const itemId = await unitItem();
    await receiveOn(IN_JUNE, [{ itemId, toLocationId: dock, handlingUnit: carton('C1') }]);
    await receiveOn(LAST_MONTH, [
      { itemId, toLocationId: dock, handlingUnit: carton('C2') },
      { itemId, toLocationId: dock, handlingUnit: carton('C3') },
    ]);
    await receiveOn(YESTERDAY, [{ itemId, toLocationId: dock, handlingUnit: carton('C4') }]);
    await putAwayOn(YESTERDAY, 'C1', bin);

    const age = await readAge();

    expect(age).toMatchObject({ packages: 4, oldAfterDays: 180, quantities: [nar('40')] });
    expect(age.bands?.map(({ packages }) => packages)).toEqual([1, 2, 1]);
  });

  it('#1785 TC1 a carton with stock of several days is as old as its oldest stock', async () => {
    const dock = await seedLocation('receiving');
    const [first, second] = [await unitItem(), await unitItem()];
    await receiveOn(IN_JUNE, [{ itemId: first, toLocationId: dock, handlingUnit: carton('C1') }]);
    await receiveOn(YESTERDAY, [
      { itemId: second, toLocationId: dock, handlingUnit: carton('C1') },
    ]);

    expect(await packagesInBands()).toEqual([0, 0, 1]);
  });

  it('#1785 TC1 a receipt that was reversed does not count, nor an adjustment that took stock out', async () => {
    const bin = await seedLocation('storage');
    const itemId = await seedItem({ unit: 'NAR' });
    const wrong = await receiveOn(IN_JUNE, [{ itemId, toLocationId: bin }]);
    await receiveOn(YESTERDAY, [{ itemId, toLocationId: bin }]);
    await adjustOn(LAST_MONTH, wrong.keyIds[0], '-2');
    await reverseOn(YESTERDAY, wrong.movementId);

    expect(await packagesInBands()).toEqual([1, 0, 0]);
  });

  it('#1785 TC1 an opening balance and a production report bring stock in', async () => {
    const bin = await seedLocation('storage');
    const [opened, produced] = [await seedItem({ unit: 'NAR' }), await seedItem({ unit: 'NAR' })];
    const lineOf = (itemId: string) => ({
      itemId,
      variantId: null,
      quantity: nar('10'),
      toLocationId: bin,
      status: 'available',
    });
    await runCommand(openingBalanceCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: IN_JUNE,
      lines: [lineOf(opened)],
    });
    await runCommand(productionReportCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: LAST_MONTH,
      sourceDocument: { type: 'work_order', id: null, code: 'WO-1' },
      consumed: [],
      produced: [lineOf(produced)],
    });

    expect(await packagesInBands()).toEqual([0, 1, 1]);
  });

  it('#1785 TC1 stock that an adjustment found again has the day of the adjustment', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const wrong = await receiveOn(IN_JUNE, [
      { itemId, toLocationId: await seedLocation('storage') },
    ]);
    await adjustOn(LAST_MONTH, wrong.keyIds[0], '10');
    await reverseOn(YESTERDAY, wrong.movementId);

    expect(await packagesInBands()).toEqual([0, 1, 0]);
  });

  it('#1785 TC1 a new status keeps the day, and counts as a movement', async () => {
    const itemId = await lotItem();
    const { keyIds } = await receiveOn(IN_JUNE, [
      { itemId, toLocationId: await seedLocation('storage'), lot: { code: 'L1' } },
    ]);
    await runCommand(changeStatusCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: YESTERDAY,
      reasonCode: 'damaged_on_floor',
      lines: [
        { stockKeyId: keyIds[0], quantity: nar('10'), toStatus: 'damaged', toStatusReason: null },
      ],
    });

    expect(await packagesInBands()).toEqual([0, 0, 1]);
    expect(await readIdle()).toMatchObject({ packages: 0 });
  });

  it('#1785 TC1 stock dated after today is new', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await receiveOn('2027-01-02', [{ itemId, toLocationId: await seedLocation('storage') }]);

    expect(await packagesInBands()).toEqual([1, 0, 0]);
    expect((await readIdle({}, stockReadPorts())).lines).toMatchObject([{ idleDays: 0 }]);
  });

  it('#1785 TC1 stock keeps the day of its lot when it is unpacked, and packed into a newer carton', async () => {
    const bin = await seedLocation('storage');
    const itemId = await unitItem(true);
    const cartonOfLot = (code: string) => ({
      itemId,
      toLocationId: bin,
      lot: { code: 'L1' },
      handlingUnit: carton(code),
    });
    const { keyIds } = await receiveOn(IN_JUNE, [cartonOfLot('C1')]);
    await receiveOn(YESTERDAY, [cartonOfLot('C2')]);

    const looseKeyId = await unpackOn(LAST_MONTH, keyIds[0]);
    expect(await packagesInBands()).toEqual([1, 0, 1]);

    const packing = {
      commandId: uuidv7(),
      businessDate: YESTERDAY,
      handlingUnit: { kind: 'existing', handlingUnitId: (await storedUnit('C2')).id },
      lines: [{ stockKeyId: looseKeyId, quantity: nar('10') }],
    };
    await runCommand(packCommand(factoryAt()), packing, PACKER);
    expect(await packagesInBands()).toEqual([0, 0, 1]);
  });

  it('#1785 TC2 keeps the date after a return', async () => {
    const [bin, floor] = [await seedLocation('storage'), await seedLocation('production')];
    const itemId = await lotItem();
    const { keyIds } = await receiveOn(IN_JUNE, [
      { itemId, toLocationId: bin, lot: { code: 'L1' } },
    ]);
    const issued = await runCommand(issueToProductionCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: LAST_MONTH,
      lines: [{ stockKeyId: keyIds[0], quantity: nar('10'), toLocationId: floor }],
    });
    expect(await readAge()).toMatchObject({ packages: 0, quantities: [] });

    const otherBin = await seedLocation('storage');
    await runCommand(returnFromProductionCommand(factoryAt()), {
      commandId: uuidv7(),
      businessDate: YESTERDAY,
      lines: [
        {
          stockKeyId: issued.data.lines[0]?.toStockKeyId,
          quantity: nar('10'),
          toLocationId: otherBin,
        },
      ],
    });
    expect(await packagesInBands()).toEqual([0, 0, 1]);
  });

  it('#1785 TC3 lists what waits longest', async () => {
    const [dock, bin] = [await seedLocation('receiving'), await seedLocation('storage')];
    const [byLot, inCartons] = [await lotItem(), await unitItem()];
    await receiveOn(IN_JUNE, [
      { itemId: byLot, toLocationId: bin, lot: { code: 'L1' } },
      { itemId: inCartons, toLocationId: dock, handlingUnit: carton('C1') },
    ]);
    await receiveOn(LAST_MONTH, [
      { itemId: inCartons, toLocationId: dock, handlingUnit: carton('C2') },
      { itemId: inCartons, toLocationId: dock, handlingUnit: carton('C3') },
    ]);
    await putAwayOn(YESTERDAY, 'C1', bin);

    const idle = await readIdle();

    expect(idle).toMatchObject({ days: 30, dayChoices: [30, 90], packages: 3, items: 2 });
    expect(idle.lines).toMatchObject([
      {
        item: { id: byLot },
        variant: null,
        lotCode: 'L1',
        packages: 1,
        quantity: nar('10'),
        firstReceivedOn: IN_JUNE,
        lastMovedOn: IN_JUNE,
        idleDays: 200,
      },
      {
        item: { id: inCartons },
        lotCode: null,
        packages: 2,
        quantity: nar('20'),
        firstReceivedOn: LAST_MONTH,
        lastMovedOn: LAST_MONTH,
        idleDays: 45,
      },
    ]);
    expect(await readIdle({ days: '90' })).toMatchObject({ days: 90, packages: 1, items: 1 });
  });

  it('#1785 TC3 a carton is idle only when none of its stock moved', async () => {
    const dock = await seedLocation('receiving');
    const [first, second] = [await unitItem(), await unitItem()];
    await receiveOn(IN_JUNE, [{ itemId: first, toLocationId: dock, handlingUnit: carton('C1') }]);
    await receiveOn(YESTERDAY, [
      { itemId: second, toLocationId: dock, handlingUnit: carton('C1') },
    ]);

    expect(await readIdle()).toMatchObject({ packages: 0, items: 0, lines: [] });
  });

  it('#1785 TC3 a carton moves when all of one of its items leaves it', async () => {
    const bin = await seedLocation('storage');
    const [kept, left, leftLater] = [await unitItem(), await unitItem(), await unitItem()];
    const { keyIds } = await receiveOn(
      IN_JUNE,
      [kept, left, leftLater].map((itemId) => ({
        itemId,
        toLocationId: bin,
        handlingUnit: carton('C1'),
      })),
    );

    await adjustOn(LAST_MONTH, keyIds[1], '-10');
    expect((await readIdle()).lines[0]).toMatchObject({ lastMovedOn: LAST_MONTH, idleDays: 45 });

    await adjustOn(YESTERDAY, keyIds[2], '-10');
    expect(await readAge()).toMatchObject({ packages: 1, quantities: [nar('10')] });
    expect(await readIdle()).toMatchObject({ packages: 0, lines: [] });
  });

  it('#1785 TC3 gives ten lines and counts them all', async () => {
    const bin = await seedLocation('storage');
    const itemId = await lotItem();
    const lots = Array.from({ length: stockHealthLimits.idleLinesMax + 2 }, (_, index) => ({
      itemId,
      toLocationId: bin,
      lot: { code: `L${index}` },
    }));
    await receiveOn(LAST_MONTH, lots.slice(1));
    await receiveOn(IN_JUNE, lots.slice(0, 1));

    const idle = await readIdle();

    expect(idle.packages).toBe(lots.length);
    expect(idle.lines).toHaveLength(stockHealthLimits.idleLinesMax);
    expect(idle.lines[0]?.lotCode).toBe('L0');
  });

  it('#1785 TC3 refuses days the pack does not offer, naming the field', async () => {
    const refusal = {
      code: 'WRITE-001',
      fields: [{ field: 'days', message: stockHealthMessages.daysNotOffered }],
    };
    expect(() => readIdle({ days: '60' })).toThrow(expect.objectContaining(refusal));
  });

  it('#1785 TC4 reads a fixed number of statements', async () => {
    const dock = await seedLocation('receiving');
    const itemId = await unitItem();
    const receiveCartons = (from: number, count: number) =>
      receiveOn(
        IN_JUNE,
        Array.from({ length: count }, (_, index) => ({
          itemId,
          toLocationId: dock,
          handlingUnit: carton(`C${from + index}`),
        })),
      );
    async function statementsOfBothReads() {
      const counting = countingReaderOf(database, clerk());
      const input = { branchId: branchId(), businessDate: TODAY };
      try {
        const { packages } = await readStockAge(counting.reader, portsWithRules, input);
        await readIdleStock(counting.reader, portsWithRules, { ...input, query: {} });
        return { packages, statements: counting.statements() };
      } finally {
        await counting.end();
      }
    }

    await receiveCartons(0, 1);
    const few = await statementsOfBothReads();
    const { linesMax } = inventoryCommandLimits;
    for (let from = 1; from < 5_000; from += linesMax) {
      await receiveCartons(from, linesMax);
    }
    const many = await statementsOfBothReads();

    expect([few.packages, many.packages]).toEqual([1, 5_001]);
    expect(many.statements).toBe(few.statements);
  });

  it('#1785 TC5 works without bands', async () => {
    const bin = await seedLocation('storage');
    const itemId = await lotItem();
    await receiveOn(YESTERDAY, [{ itemId, toLocationId: bin, lot: { code: 'NEW' } }]);
    await receiveOn(IN_JUNE, [{ itemId, toLocationId: bin, lot: { code: 'OLD' } }]);

    expect(await readAge(stockReadPorts())).toEqual({
      packages: 2,
      quantities: [nar('20')],
      bands: null,
      oldAfterDays: null,
    });
    const idle = await readIdle({}, stockReadPorts());
    expect(idle).toMatchObject({ days: null, dayChoices: [], packages: 2 });
    expect(idle.lines.map(({ lotCode }) => lotCode)).toEqual(['OLD', 'NEW']);
    expect(await readIdle({ days: '60' }, stockReadPorts())).toMatchObject({
      days: 60,
      packages: 1,
    });
  });

  it('#1785 TC1 the routes give the bands and the idle stock of the active branch', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await receiveOn(IN_JUNE, [{ itemId, toLocationId: await seedLocation('storage') }]);
    const controller = measuresController(database, {
      ports: { ...unitPorts, ...portsWithRules },
      businessDateOf: async () => TODAY,
    });
    const [here, elsewhere] = [inventoryHttpRequest(branchId()), inventoryHttpRequest(branchId(1))];

    expect((await controller.stockAge(here)).data).toMatchObject({
      packages: 1,
      bands: [{ packages: 0 }, { packages: 0 }, { packages: 1 }],
    });
    expect((await controller.idleStock(here, { days: '90' })).data).toMatchObject({ packages: 1 });
    expect((await controller.stockAge(elsewhere)).data).toMatchObject({ packages: 0 });
    expect((await controller.idleStock(elsewhere, {})).data).toMatchObject({ packages: 0 });
  });

  it('#1785 TC1 counts nothing of another tenant', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    await receiveOn(IN_JUNE, [{ itemId, toLocationId: await seedLocation('storage') }]);
    const stranger = database.fixture.tenants[1]?.users.corporate;
    if (stranger === undefined) throw new Error('The fixture needs a second tenant.');

    expect(await readAge(portsWithRules, stranger)).toMatchObject({ packages: 0, quantities: [] });
  });
});
