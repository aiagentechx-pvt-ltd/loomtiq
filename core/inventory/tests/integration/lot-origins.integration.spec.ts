import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase } from '@loomtiq/testing';
import {
  openingBalanceCommand,
  productionReportCommand,
  readLotOrigins,
  receiveStockCommand,
  reverseDocumentMovementCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { DAY, factoryAt, nar } from './handling-unit-fixtures';
import {
  clerk,
  runCommand,
  seedItem,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

type Branch = 0 | 1;

const LOT_CODE = 'LOT-1';
const FIRST_ORDER = { type: 'job', id: '0199b2a0-7c31-7abc-8def-0000000000a1', code: 'JOB-1' };
const LATER_ORDER = { type: 'job', id: '0199b2a0-7c31-7abc-8def-0000000000a2', code: 'JOB-2' };
const RECEIPT = { type: 'delivery', id: '0199b2a0-7c31-7abc-8def-0000000000a3', code: 'DEL-1' };

async function lotItem() {
  const itemId = await seedItem({ unit: 'NAR' });
  const policy = { lotTracked: true, expiryRequired: false, handlingUnitTracked: false };
  await runCommand(setTrackingDimensionsCommand, { commandId: uuidv7(), itemId, ...policy });
  return itemId;
}

/** The body of a posting that brings 10 of the item into its lot at a new place. */
async function inboundOf(itemId: string, placeType: string, branch: Branch) {
  const toLocationId = await seedLocation(placeType, branch);
  const line = { itemId, variantId: null, quantity: nar('10'), toLocationId };
  return {
    envelope: { commandId: uuidv7(), businessDate: DAY },
    line: { ...line, lot: { code: LOT_CODE } },
  };
}

async function receive(itemId: string, sourceDocument: object | null = RECEIPT) {
  const { envelope, line } = await inboundOf(itemId, 'storage', 0);
  await runCommand(receiveStockCommand(factoryAt(0)), {
    ...envelope,
    sourceDocument,
    lines: [line],
  });
}

async function open(itemId: string) {
  const { envelope, line } = await inboundOf(itemId, 'storage', 0);
  await runCommand(openingBalanceCommand(factoryAt(0)), { ...envelope, lines: [line] });
}

/** Reports 10 of the item into its lot and returns the movement. */
async function report(itemId: string, sourceDocument: object, branch: Branch = 0) {
  const { envelope, line } = await inboundOf(itemId, 'production', branch);
  const { data: posted } = await runCommand(productionReportCommand(factoryAt(branch)), {
    ...envelope,
    sourceDocument,
    consumed: [],
    produced: [{ ...line, status: 'available' }],
  });
  return posted.movementId;
}

const originsOf = (itemIds: readonly string[], user = clerk(), from = database) =>
  asUser(from, user, (tx) =>
    readLotOrigins(
      tx,
      itemIds.map((itemId) => ({ itemId, code: LOT_CODE })),
    ),
  );

const originOf = (itemId: string, madeBy: object | null) => ({ itemId, code: LOT_CODE, madeBy });

describe('the document that made a lot', () => {
  it('#1898 TC4 names the document of a receipt and of a report, and none for an opening balance', async () => {
    const [received, produced, opened, neverStored] = [
      await lotItem(),
      await lotItem(),
      await lotItem(),
      await lotItem(),
    ];
    await receive(received);
    await report(produced, FIRST_ORDER);
    await open(opened);

    const origins = await originsOf([received, produced, opened, neverStored]);

    expect(origins).toHaveLength(3);
    expect(origins).toEqual(
      expect.arrayContaining([
        originOf(received, RECEIPT),
        originOf(produced, FIRST_ORDER),
        originOf(opened, null),
      ]),
    );
  });

  it('#1898 TC4 still names the first document once others brought the lot in too', async () => {
    const itemId = await lotItem();
    await report(itemId, FIRST_ORDER);
    await receive(itemId);
    await report(itemId, LATER_ORDER);

    expect(await originsOf([itemId])).toEqual([originOf(itemId, FIRST_ORDER)]);
  });

  it('#1898 TC4 tells two lots apart that were made at the same instant', async () => {
    const [received, produced] = [await lotItem(), await lotItem()];
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      await receive(received);
      await report(produced, FIRST_ORDER);
    } finally {
      vi.useRealTimers();
    }

    expect(await originsOf([received])).toEqual([originOf(received, RECEIPT)]);
    expect(await originsOf([produced])).toEqual([originOf(produced, FIRST_ORDER)]);
  });

  it('#1898 TC4 answers nothing when no lot is asked for', async () => {
    await receive(await lotItem());

    expect(await originsOf([])).toEqual([]);
  });

  it('#1898 TC5 still names the first document after its report was reversed', async () => {
    const itemId = await lotItem();
    const movementId = await report(itemId, FIRST_ORDER);
    await runCommand(reverseDocumentMovementCommand(factoryAt(0)), {
      commandId: uuidv7(),
      businessDate: DAY,
      movementId,
      sourceDocument: FIRST_ORDER,
      reasonCode: 'wrong_lot',
    });
    await report(itemId, LATER_ORDER);

    expect(await originsOf([itemId])).toEqual([originOf(itemId, FIRST_ORDER)]);
  });

  it('#1898 TC6 names no document for a lot first made in a branch the caller cannot see', async () => {
    const itemId = await lotItem();
    await report(itemId, FIRST_ORDER, 1);
    await report(itemId, LATER_ORDER, 0);
    const homeBranchUser = tenantBranchUser(homeTenant(database), 0);

    expect(await originsOf([itemId], homeBranchUser)).toEqual([originOf(itemId, null)]);
    expect(await originsOf([itemId])).toEqual([originOf(itemId, FIRST_ORDER)]);
  });

  it('#1898 TC7 sends one statement, however many lots are asked for', async () => {
    const itemIds = [await lotItem(), await lotItem(), await lotItem()];
    for (const itemId of itemIds) {
      await receive(itemId);
    }
    const counting = countingDatabase(database.appUrl, 1);
    const countedDatabase = { ...database, app: counting.db };
    try {
      await asUser(countedDatabase, clerk(), () => Promise.resolve());
      const withoutRead = counting.statements();
      counting.reset();

      expect(await originsOf(itemIds, clerk(), countedDatabase)).toHaveLength(3);

      expect(counting.statements()).toBe(withoutRead + 1);
    } finally {
      await counting.end();
    }
  });
});
