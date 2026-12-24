import { eq } from 'drizzle-orm';
import { documentNumberErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  applyItemChange,
  cancelMaterialRequestCommand,
  raiseMaterialRequestCommand,
} from '../../index';
import { materialRequest, materialRequestLine } from '../../infra/material-request-schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { sampleItem, sampleVariant } from './item-copy-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const raise = () => raiseMaterialRequestCommand({ branchId: branchId(), ports });
const cancel = () => cancelMaterialRequestCommand({ branchId: branchId() });

async function run<Input, Result>(
  command: CommandDefinition<Input, Result>,
  body: unknown,
  granted?: ReadonlySet<string>,
) {
  return executeCommand(await callerOf(clerk(), granted), command, body);
}

function raiseBody(
  toLocationId: string,
  lines: unknown[],
  overrides: Record<string, unknown> = {},
) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-10',
    neededBy: '2026-12-15',
    toLocationId,
    lines,
    ...overrides,
  };
}

function line(
  itemId: string,
  quantity = { value: '2', unit: 'KGM' },
  variantId: string | null = null,
) {
  return { itemId, variantId, quantity };
}

function cancelBody(materialRequestId: string, overrides: Record<string, unknown> = {}) {
  return {
    commandId: uuidv7(),
    materialRequestId,
    expectedVersion: 1,
    reasonCode: 'no_longer_needed',
    ...overrides,
  };
}

async function storedRequest(id: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(materialRequest).where(eq(materialRequest.id, id)),
  );
  return rows[0];
}

async function insertRequestNumbered(number: string, toLocationId: string): Promise<string> {
  const user = clerk();
  const id = uuidv7();
  await asUser(database, user, (tx) =>
    tx.insert(materialRequest).values({
      id,
      tenantId: user.tenantId,
      branchId: branchId(),
      createdBy: user.id,
      updatedBy: user.id,
      number,
      state: 'open',
      neededBy: '2026-12-15',
      raisedOn: '2026-12-10',
      toLocationId,
      raisedByName: user.email,
    }),
  );
  return id;
}

async function raiseOne() {
  const floor = await seedLocation('production');
  const itemId = await seedItem({ unit: 'KGM' });
  const raised = await run(raise(), raiseBody(floor, [line(itemId)]));
  return raised.data.materialRequestId;
}

describe('MRI-T05 raise and cancel a material request', () => {
  beforeAll(seedMaterialRequestSeries);

  it('MRI-T05 TC1 raises an open numbered request with lines in the base unit', async () => {
    const floor = await seedLocation('production');
    const itemA = await seedItem({ unit: 'KGM', decimals: 3 });
    const itemB = await seedItem({ unit: 'MTR', decimals: 1 });
    const raised = await run(
      raise(),
      raiseBody(floor, [
        line(itemA, { value: '500', unit: 'GRM' }),
        line(itemB, { value: '4', unit: 'MTR' }),
      ]),
    );
    expect(raised.data.number).toMatch(/^MR-\d{5}$/);
    expect(raised.data.lineIds).toHaveLength(2);
    const stored = await storedRequest(raised.data.materialRequestId);
    expect(stored).toMatchObject({
      state: 'open',
      number: raised.data.number,
      toLocationId: floor,
    });
    const lines = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(materialRequestLine)
        .where(eq(materialRequestLine.materialRequestId, raised.data.materialRequestId))
        .orderBy(materialRequestLine.lineNo),
    );
    expect(lines.map((stored) => stored.id)).toEqual(raised.data.lineIds);
    expect(lines.map((stored) => stored.requestedBase)).toEqual(['0.500000', '4.000000']);
    expect(lines.map((stored) => stored.requestedQuantityUnit)).toEqual(['GRM', 'MTR']);
  });

  it('#1293 TC3 finds the item of a line whose id is in capitals', async () => {
    const floor = await seedLocation('production');
    const itemId = await seedItem({ unit: 'KGM' });

    const raised = await run(raise(), raiseBody(floor, [line(itemId.toUpperCase())]));

    expect(raised.data.lineIds).toHaveLength(1);
  });

  it('MRI-T05 TC2 returns the stored result for the same command id and refuses another body', async () => {
    const floor = await seedLocation('production');
    const itemId = await seedItem({ unit: 'KGM' });
    const body = raiseBody(floor, [line(itemId)]);
    const first = await run(raise(), body);
    const replay = await run(raise(), body);
    expect(replay.data).toEqual(first.data);
    await expect(
      run(raise(), { ...body, lines: [line(itemId, { value: '3', unit: 'KGM' })] }),
    ).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('MRI-T05 TC3 refuses a place that is storage, in another branch or inactive', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const storage = await seedLocation('storage');
    const elsewhere = await seedLocation('production', 1);
    await expect(run(raise(), raiseBody(storage, [line(itemId)]))).rejects.toMatchObject({
      fields: [{ field: 'toLocationId' }],
    });
    await expect(run(raise(), raiseBody(elsewhere, [line(itemId)]))).rejects.toMatchObject({
      fields: [{ field: 'toLocationId' }],
    });
    await expect(run(raise(), raiseBody(uuidv7(), [line(itemId)]))).rejects.toMatchObject({
      fields: [{ field: 'toLocationId' }],
    });
  });

  it('MRI-T05 TC4 refuses an unknown item and a variant of another item', async () => {
    const floor = await seedLocation('production');
    const itemId = await seedItem({ unit: 'KGM' });
    const other = sampleItem();
    const otherVariant = sampleVariant(other.id);
    unitCodeOf.set(other.baseUnitId, 'KGM');
    await asUser(database, clerk(), (tx) =>
      applyItemChange({
        tx,
        tenantId: clerk().tenantId,
        change: { item: other, variant: otherVariant },
      }),
    );
    await expect(run(raise(), raiseBody(floor, [line(uuidv7())]))).rejects.toMatchObject({
      fields: [{ field: 'lines.0.itemId' }],
    });
    await expect(
      run(raise(), raiseBody(floor, [line(itemId, undefined, otherVariant.id)])),
    ).rejects.toMatchObject({ fields: [{ field: 'lines.0.variantId' }] });
  });

  it('MRI-T05 TC5 refuses a unit with no conversion and a branch whose company has no number series', async () => {
    const floor = await seedLocation('production');
    const itemId = await seedItem({ unit: 'KGM' });
    await expect(
      run(raise(), raiseBody(floor, [line(itemId, { value: '2', unit: 'MTR' })])),
    ).rejects.toMatchObject({
      fields: [{ field: 'lines.0.quantity' }],
    });
    const noSeriesBranch = branchId(1);
    const noSeriesFloor = await seedLocation('production', 1);
    await expect(
      run(
        raiseMaterialRequestCommand({ branchId: noSeriesBranch, ports }),
        raiseBody(noSeriesFloor, [line(itemId)]),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'number' }] });
  });

  it('MRI-T05 TC6 refuses a cancel with a wrong version', async () => {
    const id = await raiseOne();
    await expect(run(cancel(), cancelBody(id, { expectedVersion: 2 }))).rejects.toMatchObject({
      code: 'WRITE-003',
    });
    expect((await storedRequest(id))?.state).toBe('open');
  });

  it('MRI-T05 TC6 cancels an open request with its reason and a higher version', async () => {
    const id = await raiseOne();
    const cancelled = await run(cancel(), cancelBody(id));
    expect(cancelled.data.version).toBe(2);
    expect(await storedRequest(id)).toMatchObject({
      state: 'cancelled',
      cancelReasonCode: 'no_longer_needed',
      version: 2,
    });
  });

  it('MRI-T05 TC7 refuses cancelling twice with request_not_open', async () => {
    const id = await raiseOne();
    await run(cancel(), cancelBody(id));
    await expect(run(cancel(), cancelBody(id, { expectedVersion: 2 }))).rejects.toMatchObject({
      refusalCode: 'request_not_open',
    });
  });

  it('MRI-T05 TC8 refuses raising and cancelling without the permission or outside the branch', async () => {
    const floor = await seedLocation('production');
    const itemId = await seedItem({ unit: 'KGM' });
    const id = await raiseOne();
    await expect(run(raise(), raiseBody(floor, [line(itemId)]), new Set())).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    await expect(run(cancel(), cancelBody(id), new Set())).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);
    await expect(
      executeCommand(await callerOf(otherBranchUser), raise(), raiseBody(floor, [line(itemId)])),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
    await expect(
      executeCommand(await callerOf(otherBranchUser), cancel(), cancelBody(id)),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
    expect((await storedRequest(id))?.state).toBe('open');
  });

  it('MRI-T05 TC9 does not find another tenant request', async () => {
    const id = await raiseOne();
    const other = database.fixture.tenants[1];
    const otherBranch = other?.branches[0];
    if (!other || !otherBranch) {
      throw new Error('the fixture needs a second tenant with a branch');
    }
    await expect(
      executeCommand(
        await callerOf(other.users.corporate),
        cancelMaterialRequestCommand({ branchId: otherBranch.id }),
        cancelBody(id),
      ),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect((await storedRequest(id))?.state).toBe('open');
  });
});

describe('a material request number another request holds', () => {
  beforeEach(async () => {
    await database.reset();
    await seedMaterialRequestSeries();
  });

  it('#370 TC3 is refused naming the number, and stores no request', async () => {
    const toLocationId = await seedLocation('production');
    const itemId = await seedItem({ unit: 'KGM' });
    const holderId = await insertRequestNumbered('MR-00001', toLocationId);

    await expect(run(raise(), raiseBody(toLocationId, [line(itemId)]))).rejects.toMatchObject({
      refusalCode: documentNumberErrors.numberTaken.code,
      fields: [{ field: 'number', message: expect.stringContaining('material_request MR-00001') }],
    });

    const stored = await asUser(database, clerk(), (tx) => tx.select().from(materialRequest));
    expect(stored.map((request) => request.id)).toEqual([holderId]);
  });
});
