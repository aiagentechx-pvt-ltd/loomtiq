import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  issueAgainstRequestCommand,
  readAllocationBoard,
  readAllocationHolds,
  releaseReservationsCommand,
} from '../../index';
import { reservation } from '../../infra/material-request-schema';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedMaterialRequestSeries,
  seedMaterialRequestSeriesAt,
  useFixtureDatabase,
} from './inventory-fixtures';
import { allocate, allocationPorts, raise, raiseAtBranch, receive } from './allocation-fixtures';
import { countingReaderOf, stockReadPorts, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-20';
const POLICY_NAME = 'inventory.allocation.policy.policyA';
const readPorts = stockReadPorts();
const reader = () => stockReaderOf(database, clerk());

function readHolds(query: { itemId?: string; pageSize?: number; pageToken?: string } = {}) {
  return readAllocationHolds(reader(), readPorts, {
    query: { pageSize: 100, ...query },
    branchId: branchId(),
  });
}

async function holdOne(itemId: string, value = '2') {
  await receive(itemId, '10');
  const raised = await raise([{ itemId, value }]);
  const [reservationId = ''] = await allocate(raised.lineIds);
  return { ...raised, reservationId, itemId };
}

function setReservedAt(reservationId: string, reservedAt: Date) {
  return asUser(database, clerk(), (tx) =>
    tx.update(reservation).set({ createdAt: reservedAt }).where(eq(reservation.id, reservationId)),
  );
}

describe('allocation holds', () => {
  beforeAll(seedMaterialRequestSeries);

  it('#1841 TC1 lists the oldest hold first', async () => {
    const ages = [
      new Date('2026-12-18T08:00:00.000Z'),
      new Date('2026-12-10T08:00:00.000Z'),
      new Date('2026-12-15T08:00:00.000Z'),
    ];
    const held: { reservationId: string; reservedAt: string }[] = [];
    for (const reservedAt of ages) {
      const itemId = await seedItem({ unit: 'KGM' });
      const one = await holdOne(itemId);
      await setReservedAt(one.reservationId, reservedAt);
      held.push({ reservationId: one.reservationId, reservedAt: reservedAt.toISOString() });
    }

    const page = await readHolds();
    const ours = page.rows.filter((row) =>
      held.some((one) => one.reservationId === row.reservationId),
    );
    expect(ours.map((row) => row.reservationId)).toEqual([
      held[1]?.reservationId,
      held[2]?.reservationId,
      held[0]?.reservationId,
    ]);
    expect(ours.map((row) => row.reservedAt)).toEqual([
      held[1]?.reservedAt,
      held[2]?.reservedAt,
      held[0]?.reservedAt,
    ]);
    const daysHeld = ours.map((row) =>
      Math.round(
        (Date.parse(`${BUSINESS_DATE}T00:00:00.000Z`) -
          Date.parse(`${row.reservedAt.slice(0, 10)}T00:00:00.000Z`)) /
          86_400_000,
      ),
    );
    expect(daysHeld).toEqual([10, 5, 2]);
  });

  it('#1841 TC2 lists open holds only', async () => {
    const openItem = await seedItem({ unit: 'KGM' });
    const open = await holdOne(openItem);
    const releasedItem = await seedItem({ unit: 'KGM' });
    const released = await holdOne(releasedItem);
    const issuedItem = await seedItem({ unit: 'KGM' });
    const issued = await holdOne(issuedItem);

    await executeCommand(
      await callerOf(clerk(), new Set(['inventory.allocation.cancel'])),
      releaseReservationsCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-11',
        reasonCode: 'plan_changed',
        reservationIds: [released.reservationId],
      },
    );
    await executeCommand(
      await callerOf(clerk(), new Set(['inventory.issue-production.save'])),
      issueAgainstRequestCommand({ branchId: branchId(), ports }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-11',
        materialRequestId: issued.requestId,
        lines: [{ reservationId: issued.reservationId, quantity: { value: '2', unit: 'KGM' } }],
      },
    );

    const ids = (await readHolds()).rows.map((row) => row.reservationId);
    expect(ids).toContain(open.reservationId);
    expect(ids).not.toContain(released.reservationId);
    expect(ids).not.toContain(issued.reservationId);
  });

  it('#1841 TC3 filters by item', async () => {
    const wanted = await seedItem({ unit: 'KGM' });
    const other = await seedItem({ unit: 'KGM' });
    const kept = await holdOne(wanted);
    const leftOut = await holdOne(other);

    const page = await readHolds({ itemId: wanted });
    expect(page.rows.map((row) => row.reservationId)).toEqual([kept.reservationId]);
    expect(page.rows.some((row) => row.reservationId === leftOut.reservationId)).toBe(false);
    expect(page.rows[0]?.item.id).toBe(wanted);
  });

  it('#1841 TC4 names the policy', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const held = await holdOne(itemId);
    const board = await readAllocationBoard(reader(), readPorts, {
      businessDate: BUSINESS_DATE,
      query: { window: 'all', pageSize: 100 },
      allocationPolicy: allocationPorts.allocationPolicy,
    });
    const row = board.rows.find((found) => found.requestLineId === held.lineIds[0]);
    expect(row?.policyName).toBe(POLICY_NAME);
  });

  it('#1841 TC6 lists only the active branch', async () => {
    await seedMaterialRequestSeriesAt(1);
    const hereItem = await seedItem({ unit: 'KGM' });
    const here = await holdOne(hereItem);
    const thereItem = await seedItem({ unit: 'KGM' });
    await receive(thereItem, '10', 1);
    const there = await raiseAtBranch([{ itemId: thereItem, value: '2' }], 1);
    const [thereReservationId = ''] = await allocate(there.lineIds, 1);

    const ids = (await readHolds()).rows.map((row) => row.reservationId);
    expect(ids).toContain(here.reservationId);
    expect(ids).not.toContain(thereReservationId);
  });

  it('#1841 TC5 reads a fixed number of statements', async () => {
    for (let count = 0; count < 50; count += 1) {
      const itemId = await seedItem({ unit: 'KGM' });
      await holdOne(itemId, '1');
    }
    const counting = countingReaderOf(database, clerk());
    try {
      const read = (pageSize: number) =>
        readAllocationHolds(counting.reader, readPorts, {
          query: { pageSize },
          branchId: branchId(),
        });
      await read(2);
      const forTwo = counting.statements();
      const page = await read(50);
      expect(page.rows).toHaveLength(50);
      expect(counting.statements() - forTwo).toBe(forTwo);
    } finally {
      await counting.end();
    }
  });
});
