import { asc, count, eq } from 'drizzle-orm';
import { inventoryEventNames } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { stampInsert, type CommandDefinition } from '@loomtiq/write';
import {
  adjustCommand,
  changeStatusCommand,
  generalIssueCommand,
  issueToProductionCommand,
  openingBalanceCommand,
  packCommand,
  productionReportCommand,
  putAwayCommand,
  putAwayHandlingUnitsCommand,
  receiveStockCommand,
  returnFromProductionCommand,
  reverseMovementCommand,
  scrapCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
  shipCommand,
  transferCommand,
  unpackCommand,
} from '../../index';
import { coreMovementTypes } from '../../domain/movement-type';
import { outboxEvent } from '../../infra/outbox-schema';
import { balance, movement, movementLine, stockKey } from '../../infra/schema';
import { internStockKey } from '../../infra/stock-key-repository';
import { unitPorts } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { availableOwnKey, writeStamp } from './stock-seed';

const DAY = '2026-12-02';
const { stockMoved, statusChanged } = inventoryEventNames;
const GRANTED = new Set([
  ...coreMovementTypes.map((type) => type.permissionKey),
  'inventory.tracking-policy.save',
]);

const database = useTestDatabase();
useFixtureDatabase(database);
const factory = () => ({ branchId: branchId(), ports: unitPorts });
const asClerk = <Result>(read: Parameters<typeof asUser<Result>>[2]) =>
  asUser(database, clerk(), read);

/** Posts a command on the sample day and returns its movement. */
async function post<Input>(
  command: CommandDefinition<Input, { movementId: string }>,
  body: Record<string, unknown>,
) {
  const envelope = { commandId: uuidv7(), businessDate: DAY };
  const posted = await runCommand(command, { ...envelope, ...body }, GRANTED);
  return posted.data.movementId;
}

/** A movement as stored: its row, its lines, the keys the lines name, and its events by name. */
async function storedMovement(movementId: string) {
  return asClerk(async (tx) => {
    const [row] = await tx.select().from(movement).where(eq(movement.id, movementId));
    if (!row) {
      throw new Error(`No movement ${movementId} is stored.`);
    }
    const lines = await tx
      .select()
      .from(movementLine)
      .where(eq(movementLine.movementId, movementId))
      .orderBy(asc(movementLine.lineNumber));
    const keys = new Map((await tx.select().from(stockKey)).map((key) => [key.id, key]));
    const events = await tx
      .select()
      .from(outboxEvent)
      .where(eq(outboxEvent.movementId, movementId));
    const eventsNamed = (name: string) => events.filter((event) => event.eventName === name);
    return { row, lines, keys, eventsNamed };
  });
}

type StoredMovement = Awaited<ReturnType<typeof storedMovement>>;

function lineEnd(keys: StoredMovement['keys'], stockKeyId: string) {
  const key = keys.get(stockKeyId);
  return {
    stockKeyId,
    locationId: key?.locationId,
    status: key?.status,
    statusReason: key?.statusReason,
    ownerKind: key?.ownerKind,
    ownerPartyId: key?.ownerPartyId,
    segmentId: key?.segmentId,
    lotId: key?.lotId,
    serialId: key?.serialId,
    handlingUnitId: key?.handlingUnitId,
  };
}

const plain = (value: string) => plainString(parseDecimal(value));

/** The payload the ledger rows call for. Every sample item's base unit is KGM. */
function payloadOfRows({ row, lines, keys }: StoredMovement) {
  return {
    movementId: row.id,
    commandId: row.commandId,
    movementType: row.movementType,
    branchId: row.branchId,
    businessDate: row.businessDate,
    occurredAt: row.postedAt.toISOString(),
    reversalOf: row.reversalOf,
    sourceDocument: row.sourceDocumentType && {
      type: row.sourceDocumentType,
      id: row.sourceDocumentId,
      code: row.sourceDocumentCode,
    },
    reasonCode: row.reasonCode,
    dispositionId: row.dispositionId,
    lines: lines.map((line) => ({
      lineId: line.id,
      lineNumber: line.lineNumber,
      itemId: keys.get(line.fromStockKeyId)?.itemId,
      variantId: keys.get(line.fromStockKeyId)?.variantId,
      from: lineEnd(keys, line.fromStockKeyId),
      to: lineEnd(keys, line.toStockKeyId),
      quantity: { value: plain(line.quantityValue), unit: line.quantityUnit },
      baseQuantity: { value: plain(line.baseQuantity), unit: 'KGM' },
    })),
  };
}

const countEvents = () =>
  asClerk(async (tx) => (await tx.select({ total: count() }).from(outboxEvent))[0]?.total);

async function firstLineOf(movementId: string) {
  const [line] = (await storedMovement(movementId)).lines;
  if (!line) {
    throw new Error(`Movement ${movementId} has no line.`);
  }
  return line;
}

/** Receives 10 KGM of a new item and returns the stock key. */
async function receivedKey(locationType = 'storage') {
  const itemId = await seedItem({ unit: 'KGM' });
  const movementId = await post(receiveStockCommand(factory()), {
    sourceDocument: null,
    lines: [
      {
        itemId,
        variantId: null,
        quantity: qty('10', 'KGM'),
        toLocationId: await seedLocation(locationType),
      },
    ],
  });
  return (await firstLineOf(movementId)).toStockKeyId;
}

/** Receives 10 KGM of an item kept by lot and in units, into a new box; `awaiting_qc` when asked. */
async function receiveBox(options: { locationType: string; inspected?: boolean }) {
  const itemId = await seedItem({ unit: 'KGM' });
  await runCommand(
    setTrackingDimensionsCommand,
    {
      commandId: uuidv7(),
      itemId,
      lotTracked: true,
      expiryRequired: false,
      handlingUnitTracked: true,
    },
    GRANTED,
  );
  if (options.inspected) {
    await runCommand(
      setInspectionRequiredCommand,
      { commandId: uuidv7(), itemId, inspectionRequired: true },
      GRANTED,
    );
  }
  const boxCode = `B-${uuidv7().slice(-8)}`;
  const movementId = await post(receiveStockCommand(factory()), {
    sourceDocument: { type: 'goods_receipt', id: uuidv7(), code: 'GR-00001' },
    lines: [
      {
        itemId,
        variantId: null,
        quantity: qty('10', 'KGM'),
        toLocationId: await seedLocation(options.locationType),
        lot: { code: 'LOT-1' },
        handlingUnit: { code: boxCode, typeKey: 'type_box' },
      },
    ],
  });
  const { toStockKeyId } = await firstLineOf(movementId);
  return { movementId, stockKeyId: toStockKeyId };
}

async function unpackBox() {
  const { stockKeyId } = await receiveBox({ locationType: 'storage' });
  return post(unpackCommand(factory()), {
    lines: [{ stockKeyId, quantity: qty('10', 'KGM') }],
  });
}

async function changeStatus(
  stockKeyId: string,
  change: { toStatus: string; dispositionId?: string },
) {
  return post(changeStatusCommand(factory()), {
    reasonCode: 'hold',
    dispositionId: change.dispositionId ?? null,
    lines: [
      {
        stockKeyId,
        quantity: qty('4', 'KGM'),
        toStatus: change.toStatus,
        toStatusReason: null,
      },
    ],
  });
}

/** 1,500 GRM of an item kept in KGM, moved to another rack. */
async function transferGrams() {
  return post(transferCommand(factory()), {
    lines: [
      {
        stockKeyId: await receivedKey(),
        quantity: qty('1500', 'GRM'),
        toLocationId: await seedLocation('storage'),
      },
    ],
  });
}

async function issueToFloor() {
  return post(issueToProductionCommand(factory()), {
    sourceDocument: { type: 'job', id: null, code: 'JOB-0001' },
    lines: [
      {
        stockKeyId: await receivedKey(),
        quantity: qty('6', 'KGM'),
        toLocationId: await seedLocation('production'),
      },
    ],
  });
}

function reverse(movementId: string) {
  return post(reverseMovementCommand(factory()), { movementId, reasonCode: 'correction' });
}

const oneLineOf = async (value: string) => [
  { stockKeyId: await receivedKey(), quantity: qty(value, 'KGM') },
];

/** One posting of each core movement type; a type with no entry fails its test. */
const postingByType: Record<string, () => Promise<string>> = {
  receipt: async () => (await receiveBox({ locationType: 'quality', inspected: true })).movementId,
  opening_balance: async () =>
    post(openingBalanceCommand(factory()), {
      lines: [
        {
          itemId: await seedItem({ unit: 'KGM' }),
          variantId: null,
          quantity: qty('8.25', 'KGM'),
          toLocationId: await seedLocation('storage'),
          status: 'available',
          statusReason: null,
        },
      ],
    }),
  put_away: async () =>
    post(putAwayCommand(factory()), {
      lines: [
        {
          stockKeyId: await receivedKey('receiving'),
          quantity: qty('10', 'KGM'),
          toLocationId: await seedLocation('storage'),
        },
      ],
    }),
  transfer: transferGrams,
  adjustment: async () =>
    post(adjustCommand(factory()), {
      reasonCode: 'count_variance',
      lines: [...(await oneLineOf('-2')), ...(await oneLineOf('3'))],
    }),
  status_change: async () =>
    changeStatus(await receivedKey(), { toStatus: 'quality_hold', dispositionId: uuidv7() }),
  issue_production: issueToFloor,
  return_production: async () => {
    const issued = await firstLineOf(await issueToFloor());
    return post(returnFromProductionCommand(factory()), {
      lines: [
        {
          stockKeyId: issued.toStockKeyId,
          quantity: qty('1', 'KGM'),
          toLocationId: await seedLocation('storage'),
        },
      ],
    });
  },
  issue_general: async () =>
    post(generalIssueCommand(factory()), { reasonCode: 'sample', lines: await oneLineOf('1.5') }),
  ship: async () =>
    post(shipCommand(factory()), {
      sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DSP-1' },
      lines: await oneLineOf('7'),
    }),
  scrap: async () => {
    const damaged = await firstLineOf(
      await changeStatus(await receivedKey(), { toStatus: 'damaged' }),
    );
    return post(scrapCommand(factory()), {
      reasonCode: 'write_off',
      lines: [{ stockKeyId: damaged.toStockKeyId, quantity: qty('4', 'KGM') }],
    });
  },
  production: async () => {
    const issued = await firstLineOf(await issueToFloor());
    return post(productionReportCommand(factory()), {
      sourceDocument: { type: 'job', id: null, code: 'JOB-0001' },
      consumed: [{ stockKeyId: issued.toStockKeyId, quantity: qty('6', 'KGM') }],
      produced: [
        {
          itemId: await seedItem({ unit: 'KGM' }),
          variantId: null,
          toLocationId: await seedLocation('production'),
          quantity: qty('5', 'KGM'),
          status: 'available',
        },
      ],
    });
  },
  reversal: async () => reverse(await transferGrams()),
  pack: async () => {
    const { toStockKeyId } = await firstLineOf(await unpackBox());
    return post(packCommand(factory()), {
      handlingUnit: { kind: 'new', code: `B-${uuidv7().slice(-8)}`, typeKey: 'type_box' },
      lines: [{ stockKeyId: toStockKeyId, quantity: qty('10', 'KGM') }],
    });
  },
  unpack: unpackBox,
};

describe('movement events', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it.each(coreMovementTypes.map((type) => type.key))(
    '#490 INT-T06 TC1 a %s writes one stock_moved event that matches its ledger rows',
    async (movementType) => {
      const postMovement = postingByType[movementType];
      if (!postMovement) {
        throw new Error(`Add a posting of the movement type ${movementType} to this test.`);
      }
      const stored = await storedMovement(await postMovement());
      const [event, ...others] = stored.eventsNamed(stockMoved);

      expect(stored.row.movementType).toBe(movementType);
      expect(others).toEqual([]);
      expect(event?.payload).toEqual({ eventId: event?.id, ...payloadOfRows(stored) });
    },
  );

  it('#490 INT-T06 TC1 a move of a whole unit names the unit and the lot on both ends', async () => {
    const { stockKeyId } = await receiveBox({ locationType: 'receiving' });
    const box = (await asClerk((tx) => tx.select().from(stockKey))).find(
      (key) => key.id === stockKeyId,
    );
    const movementId = await post(putAwayHandlingUnitsCommand(factory()), {
      lines: [{ handlingUnitId: box?.handlingUnitId, toLocationId: await seedLocation('storage') }],
    });
    const stored = await storedMovement(movementId);
    const [event] = stored.eventsNamed(stockMoved);

    expect(box?.lotId).toEqual(expect.any(String));
    expect(event?.payload).toEqual({ eventId: event?.id, ...payloadOfRows(stored) });
    expect(event?.payload).toMatchObject({
      lines: [
        {
          from: { handlingUnitId: box?.handlingUnitId, lotId: box?.lotId },
          to: { handlingUnitId: box?.handlingUnitId, lotId: box?.lotId },
        },
      ],
    });
  });

  it('#490 INT-T06 TC1 an event is stamped with the posted instant', async () => {
    const { row, eventsNamed } = await storedMovement(await transferGrams());
    const [event] = eventsNamed(stockMoved);

    expect(event?.createdAt).toEqual(row.postedAt);
    expect(event?.payload).toMatchObject({ occurredAt: row.postedAt.toISOString() });
    expect(event).toMatchObject({ branchId: row.branchId, orderingKey: row.id });
  });

  it('#490 INT-T06 TC2 a transfer gives the entered quantity and the plain base quantity', async () => {
    const { eventsNamed } = await storedMovement(await transferGrams());
    const availableOwnEnd = {
      status: 'available',
      statusReason: null,
      ownerKind: 'own',
      ownerPartyId: null,
      segmentId: null,
      lotId: null,
      serialId: null,
      handlingUnitId: null,
    };

    expect(eventsNamed(stockMoved)[0]?.payload).toMatchObject({
      lines: [
        {
          quantity: { value: '1500', unit: 'GRM' },
          baseQuantity: { value: '1.5', unit: 'KGM' },
          from: availableOwnEnd,
          to: availableOwnEnd,
        },
      ],
    });
  });

  it("#490 INT-T06 TC2b another party's stock keeps its owner in both events", async () => {
    const ownerPartyId = uuidv7();
    const dimensions = availableOwnKey({
      branchId: branchId(),
      itemId: await seedItem({ unit: 'KGM' }),
      locationId: await seedLocation('storage'),
      ownerKind: 'vendor_consigned',
      ownerPartyId,
    });
    const stockKeyId = await asClerk(async (tx) => {
      const stamp = writeStamp(clerk());
      const stored = await internStockKey(tx, stamp, dimensions);
      await tx.insert(balance).values({
        ...stampInsert(stamp),
        branchId: branchId(),
        stockKeyId: stored.id,
        qtyBase: '10',
      });
      return stored.id;
    });

    const { eventsNamed } = await storedMovement(
      await changeStatus(stockKeyId, { toStatus: 'blocked' }),
    );

    const owner = { ownerKind: 'vendor_consigned', ownerPartyId };
    for (const name of [stockMoved, statusChanged]) {
      expect(eventsNamed(name)[0]?.payload).toMatchObject({ lines: [{ from: owner, to: owner }] });
    }
  });

  it('#490 INT-T06 TC3 a status change also writes one status_changed event', async () => {
    const stored = await storedMovement(
      await changeStatus(await receivedKey(), { toStatus: 'quality_hold' }),
    );
    const [moved] = stored.eventsNamed(stockMoved);
    const [changed, ...others] = stored.eventsNamed(statusChanged);

    expect(others).toEqual([]);
    expect(changed?.id).not.toBe(moved?.id);
    expect(changed?.payload).toEqual({ eventId: changed?.id, ...payloadOfRows(stored) });
    expect(changed?.payload).toMatchObject({
      lines: [{ from: { status: 'available' }, to: { status: 'quality_hold' } }],
    });
  });

  it.each(['transfer', 'receipt', 'scrap', 'pack'])(
    '#490 INT-T06 TC3 a %s writes no status_changed event',
    async (movementType) => {
      const stored = await storedMovement((await postingByType[movementType]?.()) ?? '');

      expect(stored.eventsNamed(stockMoved)).toHaveLength(1);
      expect(stored.eventsNamed(statusChanged)).toEqual([]);
    },
  );

  it('#490 INT-T06 TC4 the reversal of a status change writes both events, statuses swapped back', async () => {
    const original = await changeStatus(await receivedKey(), { toStatus: 'blocked' });

    const { eventsNamed } = await storedMovement(await reverse(original));

    for (const name of [stockMoved, statusChanged]) {
      const [event] = eventsNamed(name);
      expect(event?.orderingKey).toBe(original);
      expect(event?.payload).toMatchObject({
        reversalOf: original,
        lines: [{ from: { status: 'blocked' }, to: { status: 'available' } }],
      });
    }
  });

  it('#490 INT-T06 TC5 a reversal gives the base quantity in the base unit and follows its original', async () => {
    const original = await transferGrams();

    const { eventsNamed } = await storedMovement(await reverse(original));
    const [event] = eventsNamed(stockMoved);

    expect(event?.orderingKey).toBe(original);
    expect(event?.payload).toMatchObject({
      lines: [
        {
          quantity: { value: '1500', unit: 'GRM' },
          baseQuantity: { value: '1.5', unit: 'KGM' },
        },
      ],
    });
  });

  const moveTo = async (locationType: string, stockKeyId: string, value: string) => ({
    lines: [
      { stockKeyId, quantity: qty(value, 'KGM'), toLocationId: await seedLocation(locationType) },
    ],
  });

  it.each([
    { refusalCode: 'insufficient_stock', command: transferCommand, value: '11' },
    { refusalCode: 'route_not_allowed', command: putAwayCommand, value: '1' },
  ])(
    '#490 INT-T06 TC6 a posting refused with $refusalCode leaves no event',
    async ({ refusalCode, command, value }) => {
      const body = await moveTo('storage', await receivedKey(), value);
      const before = await countEvents();

      await expect(post(command(factory()), body)).rejects.toMatchObject({ refusalCode });

      expect(await countEvents()).toBe(before);
    },
  );

  it('#490 INT-T06 TC6 a reversal refused after it wrote its ledger rows leaves no event', async () => {
    const putAway = await post(
      putAwayCommand(factory()),
      await moveTo('storage', await receivedKey('receiving'), '10'),
    );
    const { toStockKeyId } = await firstLineOf(putAway);
    await post(transferCommand(factory()), await moveTo('storage', toStockKeyId, '10'));
    const before = await countEvents();

    await expect(reverse(putAway)).rejects.toMatchObject({ refusalCode: 'insufficient_stock' });

    expect(await countEvents()).toBe(before);
  });

  it('#490 INT-T06 TC7 a replayed receipt keeps its one event, and a changed body adds none', async () => {
    const line = {
      itemId: await seedItem({ unit: 'KGM' }),
      variantId: null,
      quantity: qty('10', 'KGM'),
      toLocationId: await seedLocation('storage'),
    };
    const body = { commandId: uuidv7(), sourceDocument: null, lines: [line] };
    const first = await post(receiveStockCommand(factory()), body);

    expect(await post(receiveStockCommand(factory()), body)).toBe(first);
    await expect(
      post(receiveStockCommand(factory()), {
        ...body,
        lines: [{ ...line, quantity: qty('11', 'KGM') }],
      }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });

    expect(await countEvents()).toBe(1);
  });

  it('#490 INT-T06 TC8 no event holds the poster or the note', async () => {
    const note = 'Call the sample clerk';
    const movementId = await post(receiveStockCommand(factory()), {
      sourceDocument: null,
      note,
      lines: [
        {
          itemId: await seedItem({ unit: 'KGM' }),
          variantId: null,
          quantity: qty('10', 'KGM'),
          toLocationId: await seedLocation('storage'),
        },
      ],
    });
    const { row, eventsNamed } = await storedMovement(movementId);
    const payload = JSON.stringify(eventsNamed(stockMoved)[0]?.payload);

    expect(row.note).toBe(note);
    expect(payload).toContain(movementId);
    for (const personal of [clerk().id, clerk().email, row.postedByName, note]) {
      expect(payload).not.toContain(personal);
    }
  });

  it("#490 INT-T06 TC9 a command that names another branch's stock leaves no event", async () => {
    const stockKeyId = await receivedKey();
    const before = await countEvents();

    await expect(
      post(transferCommand({ ...factory(), branchId: branchId(1) }), {
        lines: [
          {
            stockKeyId,
            quantity: qty('1', 'KGM'),
            toLocationId: await seedLocation('storage', 1),
          },
        ],
      }),
    ).rejects.toMatchObject({ fields: [{ field: 'lines.0.stockKeyId' }] });

    expect(await countEvents()).toBe(before);
  });
});
