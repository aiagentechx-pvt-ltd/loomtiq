import { and, eq } from 'drizzle-orm';
import { handlingUnitErrors, materialRequestErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { httpWriteFailure } from '../../api/write-error.filter';
import {
  holdMaterialRequest,
  issueAgainstRequestCommand,
  issueUnitsAgainstRequestCommand,
  readAllocationBoard,
  unpackCommand,
  raiseMaterialRequestCommand,
  receiveStockCommand,
  setInspectionRequiredCommand,
  setTrackingDimensionsCommand,
  type InventoryPorts,
} from '../../index';
import { handlingUnitTypesPackSchema } from '../../domain';
import { handlingUnit } from '../../infra/handling-unit-schema';
import { movement, stockKey } from '../../infra/schema';
import { findReservationsOfLine } from '../../infra/reservation-repository';
import {
  balanceOf,
  branchId,
  clerk,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { inventoryHttpRequest, materialRequestController } from './inventory-http-fixture';
import { allocate, reservedAt } from './allocation-fixtures';
import { stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const DAY = '2026-12-17';
const GRANTED = new Set([
  'inventory.tracking-policy.save',
  'inventory.receipt.save',
  'inventory.material-request.save',
  'inventory.issue-production.save',
  'inventory.unpack.save',
]);

const rollPorts = {
  ...ports,
  trackingDefinitions: () => ({
    attributes: [],
    handlingUnitTypes: handlingUnitTypesPackSchema.parse({
      types: [
        {
          key: 'type_pallet',
          messageKey: 'pack.pallet',
          maxContentKeys: 0,
          mayContain: ['type_roll'],
        },
        { key: 'type_roll', messageKey: 'pack.roll', maxContentKeys: 1 },
      ],
    }).types,
  }),
};

const kgm = (value: string) => ({ value, unit: 'KGM' });

/** The specs share one database, so every unit code is new: a code names one unit per tenant. */
const freshCode = (prefix: string) => `${prefix}-${uuidv7().slice(-12)}`;

async function rollItem() {
  const itemId = await seedItem({ unit: 'KGM' });
  const policy = { lotTracked: false, expiryRequired: false, handlingUnitTracked: true };
  await runCommand(
    setTrackingDimensionsCommand,
    { commandId: uuidv7(), itemId, ...policy },
    GRANTED,
  );
  return itemId;
}

/** A roll item whose receipts are held for inspection, so its rolls cannot be issued. */
async function heldRollItem() {
  const itemId = await rollItem();
  await runCommand(setInspectionRequiredCommand, {
    commandId: uuidv7(),
    itemId,
    inspectionRequired: true,
  });
  return itemId;
}

/** Receives a roll at a place, maybe on a pallet, and returns the roll's id. */
async function receiveRoll(
  roll: { itemId: string; placeId: string; code: string; value: string },
  options: { branch?: 0 | 1; pallet?: string } = {},
): Promise<string> {
  const code = freshCode(roll.code);
  const received = await runCommand(
    receiveStockCommand({ branchId: branchId(options.branch ?? 0), ports: rollPorts }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      sourceDocument: null,
      lines: [
        {
          itemId: roll.itemId,
          variantId: null,
          quantity: kgm(roll.value),
          toLocationId: roll.placeId,
          handlingUnit: {
            code,
            typeKey: 'type_roll',
            parent:
              options.pallet === undefined
                ? null
                : { code: options.pallet, typeKey: 'type_pallet' },
          },
        },
      ],
    },
    GRANTED,
  );
  if (received.data.lines.length !== 1) {
    throw new Error(`The receipt into ${code} returned no line.`);
  }
  return unitIdOf(code);
}

async function unitIdOf(code: string): Promise<string> {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx.select({ id: handlingUnit.id }).from(handlingUnit).where(eq(handlingUnit.code, code)),
  );
  if (row === undefined) {
    throw new Error(`No handling unit ${code} is stored.`);
  }
  return row.id;
}

async function raise(lines: { itemId: string; value: string }[]) {
  const raised = await runCommand(
    raiseMaterialRequestCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: DAY,
      neededBy: '2026-12-20',
      toLocationId: await seedLocation('production'),
      lines: lines.map((line) => ({
        itemId: line.itemId,
        variantId: null,
        quantity: kgm(line.value),
      })),
    },
    GRANTED,
  );
  return raised.data;
}

interface IssueOptions {
  readonly commandId?: string;
  readonly extraPorts?: Pick<InventoryPorts, 'requestIssued'>;
}

function issueUnits(
  body: { materialRequestId: string; lines: { requestLineId: string; handlingUnitId: string }[] },
  { commandId = uuidv7(), extraPorts = {} }: IssueOptions = {},
) {
  return runCommand(
    issueUnitsAgainstRequestCommand({
      branchId: branchId(),
      ports: { ...rollPorts, ...extraPorts },
    }),
    { commandId, businessDate: DAY, ...body },
    GRANTED,
  );
}

const reservationsOf = (requestLineId: string) =>
  asUser(database, clerk(), (tx) => findReservationsOfLine(tx, requestLineId));

describe('issue whole units against a material request', () => {
  beforeAll(seedMaterialRequestSeries);

  it('INV-M2-T23b TC1 issues two rolls for one line in one movement, counts both, and closes the request', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const first = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '50' });
    const second = await receiveRoll({ itemId, placeId: store, code: 'R2', value: '50' });
    const request = await raise([{ itemId, value: '60' }]);
    const [lineId = ''] = request.lineIds;

    const { data: issued } = await issueUnits({
      materialRequestId: request.materialRequestId,
      lines: [
        { requestLineId: lineId, handlingUnitId: first },
        { requestLineId: lineId, handlingUnitId: second },
      ],
    });

    expect(issued.requestState).toBe('closed');
    expect(issued.lines).toHaveLength(2);
    expect(issued.lines.map((line) => line.issued)).toEqual([kgm('50.000000'), kgm('50.000000')]);
    for (const line of issued.lines) {
      expect(await balanceOf(line.fromStockKeyId)).toBe('0.000000');
      expect(await balanceOf(line.toStockKeyId)).toBe('50.000000');
    }
    const reservations = await reservationsOf(lineId);
    expect(reservations).toHaveLength(2);
    for (const reservation of reservations) {
      expect(reservation.reservedBase).toBe(reservation.consumedBase);
      expect(reservation.policyId).toBe('whole_unit_issue');
    }
  });

  it('#1642 TC3 still names the request as the source document of its movement', async () => {
    const itemId = await rollItem();
    const roll = await receiveRoll({
      itemId,
      placeId: await seedLocation('storage'),
      code: 'R1',
      value: '50',
    });
    const request = await raise([{ itemId, value: '50' }]);
    const [requestLineId = ''] = request.lineIds;

    const { data: issued } = await issueUnits({
      materialRequestId: request.materialRequestId,
      lines: [{ requestLineId, handlingUnitId: roll }],
    });

    const [posted] = await asUser(database, clerk(), (tx) =>
      tx.select().from(movement).where(eq(movement.id, issued.movementId)),
    );
    expect(posted).toMatchObject({
      sourceDocumentType: 'material_request',
      sourceDocumentId: request.materialRequestId,
    });
  });

  it('INV-M2-T23b TC2 leaves the request open when the rolls do not cover the line', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const roll = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '50' });
    const request = await raise([{ itemId, value: '60' }]);

    const { data: issued } = await issueUnits({
      materialRequestId: request.materialRequestId,
      lines: [{ requestLineId: request.lineIds[0] ?? '', handlingUnitId: roll }],
    });

    expect(issued.requestState).toBe('open');
  });

  it('#1852 TC2 says that something was issued after an issue of a whole roll', async () => {
    const itemId = await rollItem();
    const placeId = await seedLocation('storage');
    const roll = await receiveRoll({ itemId, placeId, code: 'R1', value: '50' });
    const { materialRequestId, lineIds } = await raise([{ itemId, value: '60' }]);
    await issueUnits({
      materialRequestId,
      lines: [{ requestLineId: lineIds[0] ?? '', handlingUnitId: roll }],
    });

    const held = await asUser(database, clerk(), (tx) =>
      holdMaterialRequest(tx, { materialRequestId, branchId: branchId() }),
    );

    expect(held).toMatchObject({ isOpen: true, hasIssues: true });
  });

  it('#1477 TC5 tells the owner of the request about an issue of whole units', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const roll = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '50' });
    const request = await raise([{ itemId, value: '60' }]);
    const requestIssued = vi.fn<NonNullable<InventoryPorts['requestIssued']>>();

    const { data: issued } = await issueUnits(
      {
        materialRequestId: request.materialRequestId,
        lines: [{ requestLineId: request.lineIds[0] ?? '', handlingUnitId: roll }],
      },
      { extraPorts: { requestIssued } },
    );

    expect(requestIssued.mock.calls.map(([, event]) => event)).toEqual([
      expect.objectContaining({
        materialRequestId: request.materialRequestId,
        forDocument: null,
        movementId: issued.movementId,
      }),
    ]);
  });

  interface RefusalSetup {
    readonly requestId: string;
    readonly lineId: string;
    /** The line for the held item, so the held roll is refused for its status, not its item. */
    readonly heldLineId: string;
    readonly otherRequestLineId: string;
    readonly rolls: Record<'own' | 'otherItem' | 'otherBranch' | 'held' | 'onPallet', string>;
    readonly palletId: string;
  }

  async function refusalSetup(): Promise<RefusalSetup> {
    const itemId = await rollItem();
    const otherItem = await rollItem();
    const heldItem = await heldRollItem();
    const store = await seedLocation('storage');
    const elsewhere = await seedLocation('storage', 1);
    const palletCode = freshCode('P1');
    const rolls = {
      own: await receiveRoll({ itemId, placeId: store, code: 'R1', value: '10' }),
      otherItem: await receiveRoll({ itemId: otherItem, placeId: store, code: 'R2', value: '10' }),
      otherBranch: await receiveRoll(
        { itemId, placeId: elsewhere, code: 'R3', value: '10' },
        { branch: 1 },
      ),
      held: await receiveRoll({ itemId: heldItem, placeId: store, code: 'R4', value: '10' }),
      onPallet: await receiveRoll(
        { itemId, placeId: store, code: 'R5', value: '10' },
        { pallet: palletCode },
      ),
    };
    const request = await raise([
      { itemId, value: '10' },
      { itemId: heldItem, value: '10' },
    ]);
    const other = await raise([{ itemId, value: '10' }]);
    const palletParent = await unitIdOf(palletCode);
    return {
      requestId: request.materialRequestId,
      lineId: request.lineIds[0] ?? '',
      heldLineId: request.lineIds[1] ?? '',
      otherRequestLineId: other.lineIds[0] ?? '',
      rolls,
      palletId: palletParent,
    };
  }

  it.each([
    {
      name: 'a roll of another item',
      line: (setup: RefusalSetup) => ({
        requestLineId: setup.lineId,
        handlingUnitId: setup.rolls.otherItem,
      }),
      field: 'lines.0.handlingUnitId',
      reason: { message: 'The handling unit holds another item than the request line.' },
    },
    {
      name: 'a roll of another branch',
      line: (setup: RefusalSetup) => ({
        requestLineId: setup.lineId,
        handlingUnitId: setup.rolls.otherBranch,
      }),
      field: 'lines.0.handlingUnitId',
      reason: { refusalCode: handlingUnitErrors.notHere.code },
    },
    {
      name: 'a held roll',
      line: (setup: RefusalSetup) => ({
        requestLineId: setup.heldLineId,
        handlingUnitId: setup.rolls.held,
      }),
      field: 'lines.0.handlingUnitId',
      reason: { message: 'status_not_allowed' },
    },
    {
      name: 'the pallet a roll sits on',
      line: (setup: RefusalSetup) => ({
        requestLineId: setup.lineId,
        handlingUnitId: setup.palletId,
      }),
      field: 'lines',
      reason: { message: 'Issue the units that hold the stock' },
    },
    {
      name: 'a line of another request',
      line: (setup: RefusalSetup) => ({
        requestLineId: setup.otherRequestLineId,
        handlingUnitId: setup.rolls.own,
      }),
      field: 'lines.0.requestLineId',
      reason: { message: 'The request line is not on this material request.' },
    },
  ])(
    'INV-M2-T23b TC3 refuses $name at its field, nothing stored',
    async ({ line, field, reason }) => {
      const setup = await refusalSetup();
      const before = await reservationsOf(setup.lineId);

      await expect(
        issueUnits({ materialRequestId: setup.requestId, lines: [line(setup)] }),
      ).rejects.toMatchObject(
        'refusalCode' in reason
          ? { refusalCode: reason.refusalCode, fields: [expect.objectContaining({ field })] }
          : { fields: [{ field, message: expect.stringContaining(reason.message) }] },
      );
      expect(await reservationsOf(setup.lineId)).toEqual(before);
    },
  );

  it('INV-M2-T23b TC3 refuses a closed request', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const first = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '10' });
    const second = await receiveRoll({ itemId, placeId: store, code: 'R2', value: '10' });
    const request = await raise([{ itemId, value: '10' }]);
    const lineId = request.lineIds[0] ?? '';
    await issueUnits({
      materialRequestId: request.materialRequestId,
      lines: [{ requestLineId: lineId, handlingUnitId: first }],
    });

    await expect(
      issueUnits({
        materialRequestId: request.materialRequestId,
        lines: [{ requestLineId: lineId, handlingUnitId: second }],
      }),
    ).rejects.toMatchObject({ refusalCode: materialRequestErrors.requestNotOpen.code });
  });

  it('INV-M2-T23b TC4 replays the same command and refuses a changed body', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const first = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '10' });
    const second = await receiveRoll({ itemId, placeId: store, code: 'R2', value: '10' });
    const request = await raise([{ itemId, value: '30' }]);
    const lineId = request.lineIds[0] ?? '';
    const commandId = uuidv7();
    const body = {
      materialRequestId: request.materialRequestId,
      lines: [{ requestLineId: lineId, handlingUnitId: first }],
    };

    const firstRun = await issueUnits(body, { commandId });
    const replayed = await issueUnits(body, { commandId });

    expect(replayed.data).toEqual(firstRun.data);
    expect(await reservationsOf(lineId)).toHaveLength(1);
    await expect(
      issueUnits(
        { ...body, lines: [{ requestLineId: lineId, handlingUnitId: second }] },
        { commandId },
      ),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('INV-M2-T23b TC5 answers over HTTP, and a closed request as 422 with its code', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const roll = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '10' });
    const another = await receiveRoll({ itemId, placeId: store, code: 'R2', value: '10' });
    const request = await raise([{ itemId, value: '10' }]);
    const lineId = request.lineIds[0] ?? '';
    const controller = materialRequestController(database, {
      ports: { ...rollPorts, ...stockReadPorts() },
    });
    const send = (handlingUnitId: string) =>
      controller.issueUnits(inventoryHttpRequest(branchId()), {
        commandId: uuidv7(),
        businessDate: DAY,
        materialRequestId: request.materialRequestId,
        lines: [{ requestLineId: lineId, handlingUnitId }],
      });

    const { data: issued } = await send(roll);
    expect(issued.requestState).toBe('closed');

    const refused = await send(another).then(
      () => null,
      (error: unknown) => error,
    );
    if (!(refused instanceof WriteError)) {
      throw new Error(`Expected request_not_open, got ${String(refused)}.`);
    }
    const mapped = httpWriteFailure(refused);
    expect(mapped.status).toBe(422);
    expect(mapped.body.code).toBe(materialRequestErrors.requestNotOpen.code);
  });

  /** Loose stock of a roll item: part of a roll unpacked onto a key with no unit. */
  async function looseOf(itemId: string, placeId: string, value: string): Promise<string> {
    const rollId = await receiveRoll({ itemId, placeId, code: 'L', value });
    const [rollKey] = await asUser(database, clerk(), (tx) =>
      tx
        .select({ id: stockKey.id })
        .from(stockKey)
        // A receipt also leaves the unit on its supplier-side key; take the one at the place.
        .where(and(eq(stockKey.handlingUnitId, rollId), eq(stockKey.locationId, placeId))),
    );
    if (rollKey === undefined) {
      throw new Error(`Roll ${rollId} has no stock key.`);
    }
    const unpacked = await runCommand(
      unpackCommand({ branchId: branchId(), ports: rollPorts }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        lines: [{ stockKeyId: rollKey.id, quantity: kgm(value) }],
      },
      GRANTED,
    );
    const [line] = unpacked.data.lines;
    if (line === undefined) {
      throw new Error('The unpack returned no line.');
    }
    return line.toStockKeyId;
  }

  it('INV-M2-T23b TC6 lets go of a loose hold left open when the rolls close the request', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const looseKey = await looseOf(itemId, store, '10');
    const first = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '50' });
    const second = await receiveRoll({ itemId, placeId: store, code: 'R2', value: '50' });
    const request = await raise([{ itemId, value: '60' }]);
    const lineId = request.lineIds[0] ?? '';
    await allocate([lineId]);
    expect(await reservedAt(database, looseKey)).toBe('10.000000');

    const { data: issued } = await issueUnits({
      materialRequestId: request.materialRequestId,
      lines: [
        { requestLineId: lineId, handlingUnitId: first },
        { requestLineId: lineId, handlingUnitId: second },
      ],
    });

    expect(issued.requestState).toBe('closed');
    expect(await reservedAt(database, looseKey)).toBe('0.000000');
    const stillHeld = (await reservationsOf(lineId)).filter(
      (row) => row.reservedBase !== row.consumedBase && row.releasedBase === '0.000000',
    );
    expect(stillHeld).toEqual([]);
  });

  function issueHeld(
    materialRequestId: string,
    line: { readonly reservationId: string; readonly value: string },
  ) {
    return runCommand(
      issueAgainstRequestCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: DAY,
        materialRequestId,
        lines: [{ reservationId: line.reservationId, quantity: kgm(line.value) }],
      },
      GRANTED,
    );
  }

  const auditedChangesOf = (reservationId: string) =>
    asUser(database, clerk(), (tx) =>
      tx
        .select({ field: auditEntryProbe.fieldName, after: auditEntryProbe.afterValue })
        .from(auditEntryProbe)
        .where(
          and(eq(auditEntryProbe.entityId, reservationId), eq(auditEntryProbe.action, 'update')),
        ),
    );

  /** Two lines with loose stock held for each; a roll has covered the first one, so its hold is left over. */
  async function requestWithLeftoverHold() {
    const store = await seedLocation('storage');
    const covered = await rollItem();
    const leftoverKeyId = await looseOf(covered, store, '10');
    const roll = await receiveRoll({ itemId: covered, placeId: store, code: 'R1', value: '50' });
    const lastItemId = await rollItem();
    await looseOf(lastItemId, store, '20');
    const { materialRequestId, lineIds } = await raise([
      { itemId: covered, value: '50' },
      { itemId: lastItemId, value: '20' },
    ]);
    const [coveredLineId = '', lastLineId = ''] = lineIds;
    const [leftoverId = ''] = await allocate([coveredLineId]);
    const [lastLineHoldId = ''] = await allocate([lastLineId]);
    await issueUnits({
      materialRequestId,
      lines: [{ requestLineId: coveredLineId, handlingUnitId: roll }],
    });
    expect(await reservedAt(database, leftoverKeyId)).toBe('10.000000');
    return { materialRequestId, covered, leftoverId, leftoverKeyId, lastLineHoldId };
  }

  it('#1739 TC1 lets go of a hold left over when an issue of the last line closes the request', async () => {
    const held = await requestWithLeftoverHold();

    const { data: issued } = await issueHeld(held.materialRequestId, {
      reservationId: held.lastLineHoldId,
      value: '20',
    });

    expect(issued.requestState).toBe('closed');
    expect(await reservedAt(database, held.leftoverKeyId)).toBe('0.000000');
    const next = await raise([{ itemId: held.covered, value: '10' }]);
    expect(await allocate(next.lineIds)).toHaveLength(1);
    expect(await reservedAt(database, held.leftoverKeyId)).toBe('10.000000');
  });

  it('#1739 TC2 keeps the other holds when an issue leaves the request open', async () => {
    const held = await requestWithLeftoverHold();

    const { data: issued } = await issueHeld(held.materialRequestId, {
      reservationId: held.lastLineHoldId,
      value: '19',
    });

    expect(issued.requestState).toBe('open');
    expect(await reservedAt(database, held.leftoverKeyId)).toBe('10.000000');
    expect(await auditedChangesOf(held.leftoverId)).toEqual([]);
  });

  it('#1739 TC3 audits the release of the leftover hold with its reason', async () => {
    const held = await requestWithLeftoverHold();

    await issueHeld(held.materialRequestId, { reservationId: held.lastLineHoldId, value: '20' });

    expect(await auditedChangesOf(held.leftoverId)).toEqual(
      expect.arrayContaining([
        { field: 'released_base', after: '10' },
        { field: 'release_reason', after: 'request_issued' },
      ]),
    );
  });

  it('#1739 TC1 lets go of the rest of the hold that the closing issue drew on', async () => {
    const itemId = await rollItem();
    const store = await seedLocation('storage');
    const looseKeyId = await looseOf(itemId, store, '30');
    const roll = await receiveRoll({ itemId, placeId: store, code: 'R1', value: '50' });
    const { materialRequestId, lineIds } = await raise([{ itemId, value: '60' }]);
    const [requestLineId = ''] = lineIds;
    const [reservationId = ''] = await allocate(lineIds);
    await issueUnits({ materialRequestId, lines: [{ requestLineId, handlingUnitId: roll }] });

    const { data: issued } = await issueHeld(materialRequestId, { reservationId, value: '10' });

    expect(issued.requestState).toBe('closed');
    expect(await reservedAt(database, looseKeyId)).toBe('0.000000');
    expect(await balanceOf(looseKeyId)).toBe('20.000000');
    expect(await reservationsOf(requestLineId)).toContainEqual(
      expect.objectContaining({
        id: reservationId,
        consumedBase: '10.000000',
        releasedBase: '20.000000',
      }),
    );
  });

  it('INV-M2-T23a TC2 shows no free stock on the board for an item kept only in rolls', async () => {
    const itemId = await rollItem();
    await receiveRoll({ itemId, placeId: await seedLocation('storage'), code: 'R1', value: '50' });
    const request = await raise([{ itemId, value: '20' }]);

    const page = await readAllocationBoard(stockReaderOf(database, clerk()), stockReadPorts(), {
      businessDate: DAY,
      query: { window: 'all', pageSize: 100 },
    });

    const row = page.rows.find((candidate) => candidate.requestLineId === request.lineIds[0]);
    expect(row?.availableToAllocate).toEqual(kgm('0'));
  });
});
