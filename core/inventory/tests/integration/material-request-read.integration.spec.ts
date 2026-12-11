import { drizzle } from 'drizzle-orm/node-postgres';
import { createPool, uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import {
  cancelMaterialRequestCommand,
  raiseMaterialRequestCommand,
  readMaterialRequest,
  readMaterialRequests,
  readRequestReservations,
  type InventoryReader,
} from '../../index';
import {
  materialRequest,
  materialRequestLine,
  reservation,
} from '../../infra/material-request-schema';
import { internStockKey } from '../../infra/stock-key-repository';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  seedMaterialRequestSeriesAt,
  useFixtureDatabase,
} from './inventory-fixtures';
import { availableOwnKey, writeStamp } from './stock-seed';
import { stockReadPorts, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const readPorts = stockReadPorts();
const wholePage = { pageSize: 500 };

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function raise(
  lines: { itemId: string; quantity?: { value: string; unit: string } }[],
  onBranch: 0 | 1 = 0,
) {
  const toLocationId = await seedLocation('production', onBranch);
  const raised = await runCommand(
    raiseMaterialRequestCommand({ branchId: branchId(onBranch), ports }),
    {
      commandId: uuidv7(),
      businessDate: '2026-12-10',
      neededBy: '2026-12-15',
      toLocationId,
      lines: lines.map((line) => ({
        itemId: line.itemId,
        variantId: null,
        quantity: line.quantity ?? { value: '10', unit: 'KGM' },
      })),
    },
  );
  return raised.data;
}

async function reserve(
  lineId: string,
  itemId: string,
  held: { reserved: string; consumed?: string; released?: string; onBranch?: 0 | 1 },
) {
  const { onBranch = 0 } = held;
  const user = clerk();
  const locationId = await seedLocation('storage', onBranch);
  return asUser(database, user, async (tx) => {
    const key = await internStockKey(
      tx,
      writeStamp(user),
      availableOwnKey({ branchId: branchId(onBranch), itemId, locationId }),
    );
    const id = uuidv7();
    await tx.insert(reservation).values({
      id,
      tenantId: user.tenantId,
      branchId: branchId(onBranch),
      createdBy: user.id,
      updatedBy: user.id,
      materialRequestLineId: lineId,
      stockKeyId: key.id,
      reservedBase: held.reserved,
      consumedBase: held.consumed ?? '0',
      releasedBase: held.released ?? '0',
      policyId: 'policy_a',
      policyVersion: 2,
      reservedByName: user.email,
    });
    return { reservationId: id, locationId };
  });
}

async function insertManyRequests(total: number, itemId: string) {
  const user = clerk();
  const toLocationId = await seedLocation('production');
  await asUser(database, user, async (tx) => {
    for (let index = 0; index < total; index += 1) {
      const id = uuidv7();
      const stamp = {
        tenantId: user.tenantId,
        branchId: branchId(),
        createdBy: user.id,
        updatedBy: user.id,
      };
      await tx.insert(materialRequest).values({
        ...stamp,
        id,
        number: `PRD-${id.slice(-8)}`,
        state: 'open',
        neededBy: '2026-12-15',
        raisedOn: '2026-12-10',
        toLocationId,
        raisedByName: user.email,
      });
      await tx.insert(materialRequestLine).values({
        ...stamp,
        materialRequestId: id,
        lineNo: 1,
        itemId,
        requestedQuantityValue: '1',
        requestedQuantityUnit: 'KGM',
        requestedBase: '1',
      });
    }
  });
}

/** A reader whose database counts every statement it sends. */
function countingReader(): {
  reader: InventoryReader;
  statements: () => number;
  end: () => Promise<void>;
} {
  const pool = createPool(database.appUrl, 2);
  let statements = 0;
  const db: AppDatabase = drizzle(pool, { logger: { logQuery: () => (statements += 1) } });
  const user = clerk();
  return {
    reader: { ...stockReaderOf(database, user), db },
    statements: () => statements,
    end: () => pool.end(),
  };
}

describe('MRI-T10 read material requests', () => {
  beforeAll(seedMaterialRequestSeries);

  it('MRI-T10 TC1 lists only the asked state, newest first, with paging', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const first = await raise([{ itemId }]);
    const second = await raise([{ itemId }]);
    const third = await raise([{ itemId }]);
    await runCommand(cancelMaterialRequestCommand({ branchId: branchId() }), {
      commandId: uuidv7(),
      materialRequestId: second.materialRequestId,
      expectedVersion: 1,
      reasonCode: 'no_longer_needed',
    });

    const firstPage = await readMaterialRequests(readerOf(), { state: 'open', pageSize: 1 });
    expect(firstPage.rows.map((row) => row.materialRequestId)).toEqual([third.materialRequestId]);
    expect(firstPage.nextPageToken).not.toBeNull();

    const secondPage = await readMaterialRequests(readerOf(), {
      state: 'open',
      pageSize: 1,
      pageToken: firstPage.nextPageToken ?? undefined,
    });
    expect(secondPage.rows.map((row) => row.materialRequestId)).toEqual([first.materialRequestId]);

    const cancelled = await readMaterialRequests(readerOf(), { state: 'cancelled', ...wholePage });
    expect(cancelled.rows.map((row) => row.materialRequestId)).toEqual([second.materialRequestId]);
    expect(cancelled.rows[0]?.lineCount).toBe(1);
    expect(cancelled.nextPageToken).toBeNull();
  });

  it('MRI-T10 TC2 gives each line its requested, allocated, issued and open quantity in the base unit', async () => {
    const heldItem = await seedItem({ unit: 'KGM' });
    const issuedItem = await seedItem({ unit: 'KGM' });
    const request = await raise([
      { itemId: heldItem, quantity: { value: '500', unit: 'GRM' } },
      { itemId: issuedItem, quantity: { value: '8', unit: 'KGM' } },
    ]);
    const [heldLineId = '', issuedLineId = ''] = request.lineIds;
    await reserve(heldLineId, heldItem, { reserved: '0.5' });
    await reserve(issuedLineId, issuedItem, { reserved: '8', consumed: '3' });

    const read = await readMaterialRequest(readerOf(), readPorts, request.materialRequestId);

    const [heldLine, issuedLine] = read?.lines ?? [];
    expect(heldLine?.requested).toEqual({ value: '0.5', unit: 'KGM' });
    expect(heldLine?.allocated).toEqual({ value: '0.5', unit: 'KGM' });
    expect(heldLine?.issued).toEqual({ value: '0', unit: 'KGM' });
    expect(heldLine?.open).toEqual({ value: '0.5', unit: 'KGM' });
    expect(issuedLine?.requested).toEqual({ value: '8', unit: 'KGM' });
    expect(issuedLine?.allocated).toEqual({ value: '5', unit: 'KGM' });
    expect(issuedLine?.issued).toEqual({ value: '3', unit: 'KGM' });
    expect(issuedLine?.open).toEqual({ value: '5', unit: 'KGM' });
    expect(read?.state).toBe('open');
    expect(read?.lineCount).toBe(2);
  });

  it('MRI-T10 TC3 gives each reservation its state, place, policy and who reserved it', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const request = await raise([{ itemId }]);
    const lineId = request.lineIds[0] ?? '';
    const held = await reserve(lineId, itemId, { reserved: '4', consumed: '1' });
    const consumed = await reserve(lineId, itemId, { reserved: '2', consumed: '2' });
    const released = await reserve(lineId, itemId, { reserved: '3', released: '3' });

    const read = await readRequestReservations(readerOf(), readPorts, request.materialRequestId);

    expect(read.rows.map((row) => row.reservationId)).toEqual([
      held.reservationId,
      consumed.reservationId,
      released.reservationId,
    ]);
    expect(read.rows.map((row) => row.state)).toEqual(['open', 'consumed', 'released']);
    expect(read.rows[0]?.reserved).toEqual({ value: '3', unit: 'KGM' });
    expect(read.rows[0]?.consumed).toEqual({ value: '1', unit: 'KGM' });
    expect(read.rows[2]?.released).toEqual({ value: '3', unit: 'KGM' });
    expect(read.rows[0]?.location.id).toBe(held.locationId);
    expect(read.rows[0]?.requestLineId).toBe(lineId);
    expect(read.rows[0]?.item.id).toBe(itemId);
    expect(read.rows[0]?.policy).toEqual({ id: 'policy_a', version: 2 });
    expect(read.rows[0]?.reservedBy).toEqual({ id: clerk().id, name: clerk().email });
  });

  it('MRI-T10 TC4 sends the same number of statements for a page of 50 as for a page of 2', async () => {
    await insertManyRequests(50, await seedItem({ unit: 'KGM' }));
    const counting = countingReader();
    try {
      await readMaterialRequests(counting.reader, { pageSize: 2 });
      const small = counting.statements();
      await readMaterialRequests(counting.reader, { pageSize: 50 });
      const large = counting.statements() - small;
      expect(large).toBe(small);
    } finally {
      await counting.end();
    }
    const page = await readMaterialRequests(readerOf(), { pageSize: 50 });
    expect(page.rows).toHaveLength(50);
  });

  it('MRI-T10 TC5 shows a caller only the requests of their own tenant and branch', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    await seedMaterialRequestSeriesAt(1);
    const atBranchOne = await raise([{ itemId }], 1);
    const atBranchZero = await raise([{ itemId }], 0);
    await reserve(atBranchOne.lineIds[0] ?? '', itemId, { reserved: '1', onBranch: 1 });
    const branchUser = readerOf(tenantBranchUser(homeTenant(database), 0));
    const otherTenant = database.fixture.tenants[1];
    if (!otherTenant) {
      throw new Error('the fixture needs a second tenant');
    }
    const stranger = readerOf(otherTenant.users.corporate);

    const seenByBranch = await readMaterialRequests(branchUser, wholePage);
    const ids = seenByBranch.rows.map((row) => row.materialRequestId);
    expect(ids).toContain(atBranchZero.materialRequestId);
    expect(ids).not.toContain(atBranchOne.materialRequestId);
    expect(
      await readMaterialRequest(branchUser, readPorts, atBranchOne.materialRequestId),
    ).toBeNull();
    expect(
      (await readRequestReservations(branchUser, readPorts, atBranchOne.materialRequestId)).rows,
    ).toHaveLength(0);

    expect((await readMaterialRequests(stranger, wholePage)).rows).toHaveLength(0);
    expect(
      await readMaterialRequest(stranger, readPorts, atBranchZero.materialRequestId),
    ).toBeNull();
    expect(
      (await readRequestReservations(stranger, readPorts, atBranchOne.materialRequestId)).rows,
    ).toHaveLength(0);
  });
});
