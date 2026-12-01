import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import {
  createLocationCommand,
  receiveStockCommand,
  setInspectionRequiredCommand,
} from '../../index';
import { location } from '../../infra/schema';
import {
  balanceOf,
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

describe('tracking policy and locations', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  async function run<Input, Result>(command: CommandDefinition<Input, Result>, body: unknown) {
    return executeCommand(await callerOf(clerk()), command, body);
  }

  function setFlag(itemId: string, inspectionRequired: boolean, commandId = uuidv7()) {
    return run(setInspectionRequiredCommand, { commandId, itemId, inspectionRequired });
  }

  async function receiveOne(itemId: string, bin: string) {
    const { data: posted } = await run(receiveStockCommand({ branchId: branchId(), ports }), {
      commandId: uuidv7(),
      businessDate: '2026-12-02',
      sourceDocument: null,
      lines: [
        { itemId, variantId: null, quantity: { value: '1', unit: 'NAR' }, toLocationId: bin },
      ],
    });
    return posted.lines[0];
  }

  it('INV-T15 TC9 makes later receipts follow the flag and leaves earlier stock alone', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const bin = await seedLocation('storage');
    await setFlag(itemId, true);
    const held = await receiveOne(itemId, bin);
    expect(held).toMatchObject({ status: 'quality_hold', statusReason: 'awaiting_qc' });
    await setFlag(itemId, false);
    const free = await receiveOne(itemId, bin);
    expect(free).toMatchObject({ status: 'available', statusReason: null });
    expect(await balanceOf(held?.toStockKeyId ?? '')).toBe('1.000000');
  });

  it('INV-T15 TC9 replays a policy command and refuses an unknown item', async () => {
    const itemId = await seedItem({ unit: 'NAR' });
    const commandId = uuidv7();
    const first = await setFlag(itemId, true, commandId);
    const replay = await setFlag(itemId, true, commandId);
    expect(replay.data).toEqual(first.data);
    await expect(setFlag(uuidv7(), true)).rejects.toMatchObject({ fields: [{ field: 'itemId' }] });
  });

  function create(body: Record<string, unknown>, branch = branchId()) {
    return run(createLocationCommand({ branchId: branch }), {
      commandId: uuidv7(),
      parentId: null,
      locationType: 'storage',
      code: 'STO',
      name: 'Storage',
      ...body,
    });
  }

  it('INV-T15 TC10 creates locations with their paths', async () => {
    const { data: receiving } = await create({ locationType: 'receiving', code: 'RCV-01' });
    expect(receiving.path).toBe('RCV-01');
    const { data: parent } = await create({});
    const { data: child } = await create({ parentId: parent.locationId, code: 'BIN-1' });
    expect(child.path).toBe('STO/BIN-1');
    const [stored] = await asUser(database, clerk(), (tx) =>
      tx.select().from(location).where(eq(location.id, child.locationId)),
    );
    expect(stored).toMatchObject({ parentId: parent.locationId, branchId: branchId() });
  });

  it('INV-T15 TC10 refuses a duplicate code, a virtual type and a parent of another branch', async () => {
    const { data: parent } = await create({});
    await create({ parentId: parent.locationId, code: 'BIN-1' });
    await expect(create({ parentId: parent.locationId, code: 'BIN-1' })).rejects.toMatchObject({
      fields: [{ field: 'code' }],
    });
    await expect(create({ locationType: 'supplier', code: 'SUP' })).rejects.toMatchObject({
      fields: [{ field: 'locationType' }],
    });
    const elsewhere = await seedLocation('storage', 1);
    await expect(create({ parentId: elsewhere, code: 'BIN-2' })).rejects.toMatchObject({
      fields: [{ field: 'parentId' }],
    });
  });
});
