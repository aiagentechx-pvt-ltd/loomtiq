import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  allocateCommand,
  cancelMaterialRequestCommand,
  raiseMaterialRequestCommand,
  releaseReservationsCommand,
  type AllocationPolicyPack,
  type AllocationPorts,
} from '../../index';
import { balance } from '../../infra/schema';
import { reservation } from '../../infra/material-request-schema';
import { findReservations, findReservationsOfLine } from '../../infra/reservation-repository';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';

const database = useTestDatabase();
useFixtureDatabase(database);

const withAllocation = new Set(['inventory.allocation.save']);
const withRelease = new Set(['inventory.allocation.cancel']);
const withCancel = new Set(['inventory.material-request.cancel']);

const oldestFirst: AllocationPolicyPack = {
  defaultPolicyId: 'policy_a',
  policies: [
    {
      id: 'policy_a',
      version: 1,
      messageKey: 'inventory.allocation.policy.policyA',
      consistency: 'none',
      order: ['first_in'],
    },
  ],
};

const allocationPorts: AllocationPorts = {
  unitCodes: ports.unitCodes,
  allocationPolicy: () => oldestFirst,
};

const release = () => releaseReservationsCommand({ branchId: branchId(), ports });

function releaseBody(reservationIds: readonly string[], commandId = uuidv7()) {
  return { commandId, businessDate: '2026-12-11', reasonCode: 'plan_changed', reservationIds };
}

async function releaseAs(reservationIds: readonly string[], granted = withRelease) {
  return executeCommand(await callerOf(clerk(), granted), release(), releaseBody(reservationIds));
}

async function raise(lines: readonly { itemId: string; value: string }[]) {
  const raised = await runCommand(raiseMaterialRequestCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-10',
    neededBy: '2026-12-15',
    toLocationId: await seedLocation('production'),
    lines: lines.map((line) => ({
      itemId: line.itemId,
      variantId: null,
      quantity: { value: line.value, unit: 'KGM' },
    })),
  });
  return { requestId: raised.data.materialRequestId, lineIds: raised.data.lineIds };
}

async function allocate(requestLineIds: readonly string[]) {
  const held = await executeCommand(
    await callerOf(clerk(), withAllocation),
    allocateCommand({ branchId: branchId(), ports: allocationPorts }),
    { commandId: uuidv7(), businessDate: '2026-12-11', requestLineIds },
  );
  return held.data.lines.flatMap((line) => line.taken.map((taken) => taken.reservationId));
}

async function receive(itemId: string, value: string) {
  const storage = await seedLocation('storage');
  const posted = await receiveStockAt(itemId, storage, { value, unit: 'KGM' });
  return posted.data.lines.map((line) => line.toStockKeyId).join('');
}

async function reservedAt(stockKeyId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(balance).where(eq(balance.stockKeyId, stockKeyId)),
  );
  return rows[0]?.reservedBase;
}

async function storedReservation(id: string) {
  const [row] = await asUser(database, clerk(), (tx) => findReservations(tx, [id]));
  return row;
}

describe('MRI-T08 release reservations', () => {
  beforeAll(seedMaterialRequestSeries);

  it('MRI-T08 TC1 releases an open reservation with a reason and lowers the reserved quantity', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const { lineIds } = await raise([{ itemId, value: '4' }]);
    const [reservationId = ''] = await allocate(lineIds);
    expect(await reservedAt(keyId)).toBe('4.000000');

    const { data: released } = await releaseAs([reservationId]);

    expect(released.released).toEqual([{ reservationId, quantity: { value: '4', unit: 'KGM' } }]);
    expect(await storedReservation(reservationId)).toMatchObject({
      reservedBase: '4.000000',
      releasedBase: '4.000000',
      consumedBase: '0.000000',
    });
    expect(await reservedAt(keyId)).toBe('0.000000');
  });

  it('MRI-T08 TC2 refuses releasing a released or fully issued reservation', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const { lineIds } = await raise([{ itemId, value: '4' }]);
    const [releasedId = ''] = await allocate(lineIds);
    await releaseAs([releasedId]);
    const { lineIds: otherLineIds } = await raise([{ itemId, value: '3' }]);
    const [issuedId = ''] = await allocate(otherLineIds);
    await asUser(database, clerk(), (tx) =>
      tx.update(reservation).set({ consumedBase: '3' }).where(eq(reservation.id, issuedId)),
    );

    await expect(releaseAs([releasedId])).rejects.toMatchObject({
      refusalCode: 'reservation_not_open',
    });
    await expect(releaseAs([issuedId])).rejects.toMatchObject({
      refusalCode: 'reservation_not_open',
    });
    expect(await reservedAt(keyId)).toBe('3.000000');
  });

  it('MRI-T08 TC3 releases both holds of a cancelled request and frees the stock for another', async () => {
    const itemA = await seedItem({ unit: 'KGM' });
    const itemB = await seedItem({ unit: 'KGM' });
    const keyA = await receive(itemA, '5');
    const keyB = await receive(itemB, '5');
    const { requestId, lineIds } = await raise([
      { itemId: itemA, value: '5' },
      { itemId: itemB, value: '5' },
    ]);
    const heldIds = await allocate(lineIds);
    expect(heldIds).toHaveLength(2);

    await executeCommand(
      await callerOf(clerk(), withCancel),
      cancelMaterialRequestCommand({ branchId: branchId() }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-11',
        materialRequestId: requestId,
        expectedVersion: 1,
        reasonCode: 'no_longer_needed',
      },
    );

    for (const id of heldIds) {
      expect(await storedReservation(id)).toMatchObject({ releasedBase: '5.000000' });
    }
    expect(await reservedAt(keyA)).toBe('0.000000');
    expect(await reservedAt(keyB)).toBe('0.000000');
    const { lineIds: nextLineIds } = await raise([{ itemId: itemA, value: '5' }]);
    const nextHeld = await allocate(nextLineIds);
    expect(nextHeld).toHaveLength(1);
    const [heldByNext] = await asUser(database, clerk(), (tx) =>
      findReservationsOfLine(tx, nextLineIds[0] ?? ''),
    );
    expect(heldByNext).toMatchObject({ stockKeyId: keyA, reservedBase: '5.000000' });
  });

  it('MRI-T08 TC4 refuses releasing without the permission or outside the branch, and replays the same command id', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const { lineIds } = await raise([{ itemId, value: '4' }]);
    const [reservationId = ''] = await allocate(lineIds);

    await expect(releaseAs([reservationId], new Set())).rejects.toMatchObject({ code: 'AUTH-005' });
    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);
    await expect(
      executeCommand(
        await callerOf(otherBranchUser, withRelease),
        release(),
        releaseBody([reservationId]),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
    expect(await reservedAt(keyId)).toBe('4.000000');

    const body = releaseBody([reservationId]);
    const caller = await callerOf(clerk(), withRelease);
    const first = await executeCommand(caller, release(), body);
    const replay = await executeCommand(caller, release(), body);
    expect(replay.data).toEqual(first.data);
    expect(await reservedAt(keyId)).toBe('0.000000');
  });
});
