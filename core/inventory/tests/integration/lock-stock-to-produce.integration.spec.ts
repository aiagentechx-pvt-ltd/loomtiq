import { eq } from 'drizzle-orm';
import { allocationErrors, type ProductionReportCommand } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { deriveCommandId } from '@loomtiq/write';
import {
  cancelMaterialRequestCommand,
  issueAgainstRequestCommand,
  issueHandlingUnitsToProductionCommand,
  issueToProductionCommand,
  lockStockToProduce,
  productionReportCommand,
  releaseReservationsCommand,
  setTrackingDimensionsCommand,
} from '../../index';
import { materialRequest } from '../../infra/material-request-schema';
import { balance } from '../../infra/schema';
import { allocate, raise, reservedAt } from './allocation-fixtures';
import { DAY, factoryAt, receiveAt, unitReads } from './handling-unit-fixtures';
import {
  balanceOf,
  branchId,
  clerk,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { meetBetweenPostings, runTogether, type PeerSession } from './meet-between-postings';
import { stillPending } from './still-pending';

const database = useTestDatabase();
useFixtureDatabase(database);

type ProducedLine = ProductionReportCommand['produced'][number];

const WAIT_MS = 250;
const ORDER = { type: 'peer_order', id: uuidv7(), code: 'ORDER-1' };
const FULFILLED = { status: 'fulfilled' };
const kgm = (value: string) => qty(value, 'KGM');

beforeEach(async () => {
  await database.reset();
  unitCodeOf.clear();
  await seedMaterialRequestSeries();
});

const outputOf = (itemId: string, toLocationId: string, stated: Partial<ProducedLine> = {}) => ({
  itemId,
  variantId: null,
  quantity: kgm('5'),
  toLocationId,
  status: 'available' as const,
  statusReason: null,
  ...stated,
});

const issueBody = (stockKeyId: string, toLocationId: string, commandId = uuidv7()) => ({
  commandId,
  businessDate: DAY,
  sourceDocument: ORDER,
  lines: [{ stockKeyId, quantity: kgm('5'), toLocationId }],
});

const reportBody = (
  consumedKeyId: string,
  report: { commandId?: string; produced?: ProducedLine[] } = {},
) => ({
  commandId: report.commandId ?? uuidv7(),
  businessDate: DAY,
  sourceDocument: ORDER,
  consumed: [{ stockKeyId: consumedKeyId, quantity: kgm('5') }],
  produced: report.produced ?? [],
});

const consume = (consumedKeyId: string, produced: ProducedLine[] = []) =>
  runCommand(productionReportCommand(factoryAt()), reportBody(consumedKeyId, { produced }));

/**
 * 45 kilograms in the store and 5 at the production place, none of it consumed before. Another item
 * was produced before: on a branch's first report, commands wait for each other to make its places.
 */
async function stockInStoreAndOnFloor() {
  const store = await seedLocation('storage');
  const floor = await seedLocation('production');
  await runCommand(productionReportCommand(factoryAt()), {
    commandId: uuidv7(),
    businessDate: DAY,
    sourceDocument: ORDER,
    consumed: [],
    produced: [outputOf(await seedItem({ unit: 'KGM' }), store)],
  });
  const { data: received } = await receiveStockAt(
    await seedItem({ unit: 'KGM' }),
    store,
    kgm('50'),
  );
  const storeKeyId = received.lines[0]?.toStockKeyId ?? '';
  const { data: issued } = await runCommand(
    issueToProductionCommand(factoryAt()),
    issueBody(storeKeyId, floor),
  );
  return { store, floor, storeKeyId, floorKeyId: issued.lines[0]?.toStockKeyId ?? '' };
}

type Stock = Awaited<ReturnType<typeof stockInStoreAndOnFloor>>;

/** Issues 5 kilograms from the store and consumes them, in one transaction. */
function issueAndConsume(stock: Stock, commandId: string, produced: ProducedLine[] = []) {
  return runTogether(commandId, async (session) => {
    await lockStockToProduce(session, {
      branchId: branchId(),
      materialRequestId: null,
      moved: [{ stockKeyId: stock.storeKeyId, toLocationId: stock.floor }],
      movedUnits: [],
      consumedKeyIds: [],
      produced,
    });
    const issued = await session.executeNested(
      issueToProductionCommand(factoryAt()),
      issueBody(stock.storeKeyId, stock.floor, deriveCommandId(commandId, 'issue')),
    );
    await session.executeNested(
      productionReportCommand(factoryAt()),
      reportBody(issued.lines[0]?.toStockKeyId ?? '', {
        commandId: deriveCommandId(commandId, 'consume'),
        produced,
      }),
    );
  });
}

describe('stock that is issued and consumed in one command', () => {
  it('#1704 TC1 both finish when the same stock is consumed on the floor between the two postings', async () => {
    const stock = await stockInStoreAndOnFloor();
    const commandId = uuidv7();
    const issue = {
      commandId: deriveCommandId(commandId, 'issue'),
      stockKeyId: stock.storeKeyId,
    };

    const outcome = await meetBetweenPostings(database, issue, {
      command: () => issueAndConsume(stock, commandId),
      other: () => consume(stock.floorKeyId),
    });

    expect(outcome).toMatchObject({ commandOutcome: FULFILLED, otherOutcome: FULFILLED });
    expect(await balanceOf(stock.storeKeyId)).toBe('40.000000');
    expect(await balanceOf(stock.floorKeyId)).toBe('0.000000');
  });

  it('#1704 TC1 both finish when the stock on the floor is consumed first', async () => {
    const stock = await stockInStoreAndOnFloor();
    const floorReport = reportBody(stock.floorKeyId);
    const consumption = { commandId: floorReport.commandId, stockKeyId: stock.floorKeyId };

    const outcome = await meetBetweenPostings(database, consumption, {
      command: () => runCommand(productionReportCommand(factoryAt()), floorReport),
      other: () => issueAndConsume(stock, uuidv7()),
    });

    expect(outcome).toMatchObject({ commandOutcome: FULFILLED, otherOutcome: FULFILLED });
    expect(await balanceOf(stock.storeKeyId)).toBe('40.000000');
    expect(await balanceOf(stock.floorKeyId)).toBe('0.000000');
  });

  it('#1704 TC4 leaves stock of another branch unlocked, and the issue refuses it', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const { data: received } = await receiveAt(1, [
      {
        itemId,
        variantId: null,
        quantity: kgm('50'),
        toLocationId: await seedLocation('storage', 1),
      },
    ]);
    const elsewhereKeyId = received.lines[0]?.toStockKeyId ?? '';
    const floor = await seedLocation('production');
    const issue = issueBody(elsewhereKeyId, floor);
    const refusedAlone = await runCommand(issueToProductionCommand(factoryAt()), issue).catch(
      (error: unknown) => error,
    );
    const lockable = () =>
      asUser(database, clerk(), (tx) =>
        tx
          .select({ stockKeyId: balance.stockKeyId })
          .from(balance)
          .where(eq(balance.stockKeyId, elsewhereKeyId))
          .for('update', { skipLocked: true }),
      );

    const attempt = runTogether(uuidv7(), async (session) => {
      await lockStockToProduce(session, {
        branchId: branchId(),
        materialRequestId: null,
        moved: [{ stockKeyId: elsewhereKeyId, toLocationId: floor }],
        movedUnits: [],
        consumedKeyIds: [elsewhereKeyId],
        produced: [],
      });
      expect(await lockable()).toEqual([{ stockKeyId: elsewhereKeyId }]);
      await session.executeNested(issueToProductionCommand(factoryAt()), {
        ...issue,
        commandId: uuidv7(),
      });
    });

    await expect(attempt).rejects.toEqual(refusedAlone);
  });
});

describe('stock that is held by a material request and consumed in the command that issues it', () => {
  /** 50 kilograms in the store, 40 of them held by a request for the production place. */
  async function heldStock() {
    const itemId = await seedItem({ unit: 'KGM' });
    const store = await seedLocation('storage');
    const { data: received } = await receiveStockAt(itemId, store, kgm('50'));
    const { requestId, lineIds, floor } = await raise([{ itemId, value: '40' }]);
    const [reservationId = ''] = await allocate(lineIds);
    const issue = {
      businessDate: DAY,
      materialRequestId: requestId,
      lines: [{ reservationId, quantity: kgm('5') }],
    };
    return {
      storeKeyId: received.lines[0]?.toStockKeyId ?? '',
      floor,
      requestId,
      reservationId,
      issue,
    };
  }

  type HeldStock = Awaited<ReturnType<typeof heldStock>>;

  const lockHeldStock = (session: PeerSession, held: HeldStock) =>
    lockStockToProduce(session, {
      branchId: branchId(),
      materialRequestId: held.requestId,
      moved: [{ stockKeyId: held.storeKeyId, toLocationId: held.floor }],
      movedUnits: [],
      consumedKeyIds: [],
      produced: [],
    });

  async function stateOf(held: HeldStock, floorKeyId: string) {
    const [request] = await asUser(database, clerk(), (tx) =>
      tx.select().from(materialRequest).where(eq(materialRequest.id, held.requestId)),
    );
    return {
      store: await balanceOf(held.storeKeyId),
      reserved: await reservedAt(database, held.storeKeyId),
      floor: await balanceOf(floorKeyId),
      request: request?.state,
    };
  }

  it('#1704 TC2 leaves the same balances and the same hold as two separate commands', async () => {
    const apart = await heldStock();
    const { data: issuedApart } = await runCommand(issueAgainstRequestCommand(factoryAt()), {
      ...apart.issue,
      commandId: uuidv7(),
    });
    const apartFloorKeyId = issuedApart.lines[0]?.toStockKeyId ?? '';
    await consume(apartFloorKeyId);

    const together = await heldStock();
    const commandId = uuidv7();
    let floorKeyId = '';
    await runTogether(commandId, async (session) => {
      await lockHeldStock(session, together);
      const issued = await session.executeNested(issueAgainstRequestCommand(factoryAt()), {
        ...together.issue,
        commandId: deriveCommandId(commandId, 'issue'),
      });
      floorKeyId = issued.lines[0]?.toStockKeyId ?? '';
      await session.executeNested(
        productionReportCommand(factoryAt()),
        reportBody(floorKeyId, { commandId: deriveCommandId(commandId, 'consume') }),
      );
    });

    const state = await stateOf(together, floorKeyId);
    expect(state).toEqual({
      store: '45.000000',
      reserved: '35.000000',
      floor: '0.000000',
      request: 'open',
    });
    expect(state).toEqual(await stateOf(apart, apartFloorKeyId));
  });

  it('#1704 TC2 issues although its hold is being released, and the release is refused', async () => {
    const held = await heldStock();
    const commandId = uuidv7();
    let release: Promise<unknown> = Promise.resolve();

    await runTogether(commandId, async (session) => {
      await lockHeldStock(session, held);
      release = runCommand(
        releaseReservationsCommand(factoryAt()),
        {
          commandId: uuidv7(),
          reasonCode: 'no_longer_needed',
          reservationIds: [held.reservationId],
        },
        new Set(['inventory.allocation.cancel']),
      );
      expect(await stillPending(release, WAIT_MS)).toBe(true);
      await session.executeNested(issueAgainstRequestCommand(factoryAt()), {
        ...held.issue,
        commandId: deriveCommandId(commandId, 'issue'),
      });
    });

    await expect(release).rejects.toMatchObject({
      refusalCode: allocationErrors.reservationNotOpen.code,
    });
    expect(await reservedAt(database, held.storeKeyId)).toBe('35.000000');
  });

  it('#1704 TC2 issues although its request is being cancelled, and the cancel lets the rest go', async () => {
    const held = await heldStock();
    const commandId = uuidv7();
    let cancel: Promise<unknown> = Promise.resolve();

    await runTogether(commandId, async (session) => {
      await lockHeldStock(session, held);
      cancel = runCommand(cancelMaterialRequestCommand({ branchId: branchId() }), {
        commandId: uuidv7(),
        materialRequestId: held.requestId,
        expectedVersion: 1,
        reasonCode: 'no_longer_needed',
      });
      expect(await stillPending(cancel, WAIT_MS)).toBe(true);
      await session.executeNested(issueAgainstRequestCommand(factoryAt()), {
        ...held.issue,
        commandId: deriveCommandId(commandId, 'issue'),
      });
    });
    await cancel;

    expect(await balanceOf(held.storeKeyId)).toBe('45.000000');
    expect(await reservedAt(database, held.storeKeyId)).toBe('0.000000');
  });
});

describe('handling units and output in one command', () => {
  const inBox = (code: string) => ({
    code,
    typeKey: 'type_box',
    parent: null,
    attributes: [],
  });

  async function trackedItem(tracked: { lotTracked: boolean }) {
    const itemId = await seedItem({ unit: 'KGM' });
    await runCommand(setTrackingDimensionsCommand, {
      commandId: uuidv7(),
      itemId,
      expiryRequired: false,
      handlingUnitTracked: true,
      ...tracked,
    });
    return itemId;
  }

  it('#1704 TC3 a whole unit that is issued and partly consumed holds the rest', async () => {
    const store = await seedLocation('storage');
    const floor = await seedLocation('production');
    await receiveAt(0, [
      {
        itemId: await trackedItem({ lotTracked: false }),
        variantId: null,
        quantity: kgm('50'),
        toLocationId: store,
        handlingUnit: inBox('BOX-1'),
      },
    ]);
    const { id: handlingUnitId } = await unitReads(database).storedUnit('BOX-1');
    const commandId = uuidv7();
    let line: { handlingUnitId: string; toStockKeyId: string } | undefined;

    await runTogether(commandId, async (session) => {
      const movedUnits = [{ handlingUnitId, toLocationId: floor }];
      await lockStockToProduce(session, {
        branchId: branchId(),
        materialRequestId: null,
        moved: [],
        movedUnits,
        consumedKeyIds: [],
        produced: [],
      });
      const issued = await session.executeNested(
        issueHandlingUnitsToProductionCommand(factoryAt()),
        {
          commandId: deriveCommandId(commandId, 'issue'),
          businessDate: DAY,
          sourceDocument: ORDER,
          lines: movedUnits,
        },
      );
      line = issued.lines[0];
      await session.executeNested(
        productionReportCommand(factoryAt()),
        reportBody(line?.toStockKeyId ?? '', {
          commandId: deriveCommandId(commandId, 'consume'),
        }),
      );
    });

    expect(line?.handlingUnitId).toBe(handlingUnitId);
    expect(await balanceOf(line?.toStockKeyId ?? '')).toBe('45.000000');
  });

  it.each([
    {
      name: 'on a stock key that is new to both',
      output: async (store: string) => outputOf(await seedItem({ unit: 'KGM' }), store),
    },
    {
      name: 'that is held for inspection',
      output: async (store: string) =>
        outputOf(await seedItem({ unit: 'KGM' }), store, { status: 'quality_hold' }),
    },
    {
      name: 'of a stored lot in a stored unit',
      output: async (store: string) => {
        const lot = {
          code: 'LOT-1',
          originPartyId: null,
          originLotCode: null,
          manufactureDate: null,
          expiryDate: null,
          retestDate: null,
          attributes: [],
        };
        const itemId = await trackedItem({ lotTracked: true });
        const line = outputOf(itemId, store, { lot, handlingUnit: inBox('BOX-1') });
        const { status: _status, statusReason: _reason, ...received } = line;
        await receiveAt(0, [received]);
        return line;
      },
    },
  ])('#1704 TC1 two commands that bring in output $name both finish', async ({ output }) => {
    const stock = await stockInStoreAndOnFloor();
    // Consumed before, so the two do not already wait for each other to make its consumption key.
    await runCommand(
      issueToProductionCommand(factoryAt()),
      issueBody(stock.storeKeyId, stock.floor),
    );
    await consume(stock.floorKeyId);
    const produced = [await output(stock.store)];
    const commandId = uuidv7();
    const issue = {
      commandId: deriveCommandId(commandId, 'issue'),
      stockKeyId: stock.storeKeyId,
    };

    const outcome = await meetBetweenPostings(database, issue, {
      command: () => issueAndConsume(stock, commandId, produced),
      other: () => consume(stock.floorKeyId, produced),
    });

    expect(outcome).toMatchObject({ commandOutcome: FULFILLED, otherOutcome: FULFILLED });
  });
});
