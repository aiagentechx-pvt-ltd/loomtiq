import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  allocateCommand,
  type AllocateFactoryInput,
  changeStatusCommand,
  raiseMaterialRequestCommand,
  readAllocationProposal,
  receiveStockCommand,
  setTrackingDimensionsCommand,
  transferCommand,
  unpackCommand,
  type AllocationPolicyPack,
} from '../../index';
import { handlingUnitTypesPackSchema } from '../../domain';
import { balance } from '../../infra/schema';
import { findReservations, findReservationsOfLine } from '../../infra/reservation-repository';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import { stockReaderOf } from './stock-read-fixture';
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

const ALLOCATE_PERMISSION = 'inventory.allocation.save';
const withAllocation = new Set([ALLOCATE_PERMISSION]);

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

const allocationPorts: AllocateFactoryInput['ports'] = {
  unitCodes: ports.unitCodes,
  branchToday: ports.branchToday,
  allocationPolicy: () => oldestFirst,
};

const allocate = () => allocateCommand({ branchId: branchId(), ports: allocationPorts });

function allocateBody(requestLineIds: readonly string[], commandId = uuidv7()) {
  return { commandId, businessDate: '2026-12-11', requestLineIds };
}

async function allocateAs(requestLineIds: readonly string[], granted = withAllocation) {
  return executeCommand(await callerOf(clerk(), granted), allocate(), allocateBody(requestLineIds));
}

async function raise(itemId: string, value: string) {
  const raised = await runCommand(raiseMaterialRequestCommand({ branchId: branchId(), ports }), {
    commandId: uuidv7(),
    businessDate: '2026-12-10',
    neededBy: '2026-12-15',
    toLocationId: await seedLocation('production'),
    lines: [{ itemId, variantId: null, quantity: { value, unit: 'KGM' } }],
  });
  return raised.data.lineIds;
}

async function receive(itemId: string, value: string) {
  const posted = await receiveStockAt(itemId, await seedLocation('storage'), {
    value,
    unit: 'KGM',
  });
  return posted.data.lines[0]?.toStockKeyId ?? '';
}

async function reservedAt(stockKeyId: string) {
  const [row] = await asUser(database, clerk(), (tx) =>
    tx
      .select({ reserved: balance.reservedBase })
      .from(balance)
      .where(eq(balance.stockKeyId, stockKeyId)),
  );
  return row?.reserved;
}

async function reservationsOfLine(requestLineId: string) {
  return asUser(database, clerk(), (tx) => findReservationsOfLine(tx, requestLineId));
}

describe('MRI-T07 allocate', () => {
  beforeAll(seedMaterialRequestSeries);

  it('MRI-T07 TC1 holds free stock with the policy id and version and raises the reserved quantity', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const [lineId = ''] = await raise(itemId, '4');

    const { data: allocation } = await allocateAs([lineId]);

    const [allocated] = allocation.lines;
    expect(allocated?.policy).toEqual({ id: 'policy_a', version: 1 });
    expect(allocated?.taken).toEqual([
      expect.objectContaining({ stockKeyId: keyId, quantity: { value: '4', unit: 'KGM' } }),
    ]);
    expect(allocated?.short).toEqual({ value: '0', unit: 'KGM' });
    const reservationIds = allocated?.taken.map((taken) => taken.reservationId) ?? [];
    const stored = await asUser(database, clerk(), (tx) => findReservations(tx, reservationIds));
    expect(stored).toEqual([
      expect.objectContaining({
        stockKeyId: keyId,
        materialRequestLineId: lineId,
        policyId: 'policy_a',
        policyVersion: 1,
      }),
    ]);
    expect(Number(await reservedAt(keyId))).toBe(4);
  });

  it('MRI-T07 TC2 holds nothing more for a line that is already fully allocated', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const [lineId = ''] = await raise(itemId, '4');
    await allocateAs([lineId]);

    const { data: allocation } = await allocateAs([lineId]);

    expect(allocation.lines[0]?.taken).toEqual([]);
    expect(allocation.lines[0]?.short).toEqual({ value: '0', unit: 'KGM' });
    expect(await reservationsOfLine(lineId)).toHaveLength(1);
    expect(Number(await reservedAt(keyId))).toBe(4);
  });

  it('MRI-T07 TC3 lets two allocations race for the last stock without reserving more than on-hand', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '5');
    const [firstLine = ''] = await raise(itemId, '5');
    const [secondLine = ''] = await raise(itemId, '5');

    const outcomes = await Promise.allSettled([allocateAs([firstLine]), allocateAs([secondLine])]);

    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    for (const outcome of refused) {
      expect(JSON.stringify(outcome.reason)).toContain('unreserved');
    }
    const held = [
      ...(await reservationsOfLine(firstLine)),
      ...(await reservationsOfLine(secondLine)),
    ];
    expect(held).toHaveLength(1);
    expect(Number(await reservedAt(keyId))).toBe(5);
  });

  it('MRI-T07 TC4 refuses to transfer or change the status of allocated stock', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '5');
    const [lineId = ''] = await raise(itemId, '5');
    await allocateAs([lineId]);

    await expect(
      runCommand(transferCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-11',
        lines: [
          {
            stockKeyId: keyId,
            quantity: { value: '1', unit: 'KGM' },
            toLocationId: await seedLocation('storage'),
          },
        ],
      }),
    ).rejects.toMatchObject({ fields: [{ message: expect.stringContaining('unreserved') }] });
    await expect(
      runCommand(changeStatusCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: '2026-12-11',
        reasonCode: 'write_off',
        dispositionId: null,
        lines: [
          {
            stockKeyId: keyId,
            quantity: { value: '1', unit: 'KGM' },
            toStatus: 'damaged',
            toStatusReason: null,
          },
        ],
      }),
    ).rejects.toMatchObject({ fields: [{ message: expect.stringContaining('unreserved') }] });
    expect(Number(await reservedAt(keyId))).toBe(5);
  });

  it('MRI-T07 TC5 returns the stored result for the same command id', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const [lineId = ''] = await raise(itemId, '4');
    const body = allocateBody([lineId]);

    const caller = await callerOf(clerk(), withAllocation);
    const first = await executeCommand(caller, allocate(), body);
    const replay = await executeCommand(caller, allocate(), body);

    expect(replay.data).toEqual(first.data);
    expect(await reservationsOfLine(lineId)).toHaveLength(1);
    expect(Number(await reservedAt(keyId))).toBe(4);
  });

  it('MRI-T07 TC6 refuses allocating without the permission or outside the branch', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const keyId = await receive(itemId, '10');
    const [lineId = ''] = await raise(itemId, '4');

    await expect(allocateAs([lineId], new Set())).rejects.toMatchObject({ code: 'AUTH-005' });
    const otherBranchUser = tenantBranchUser(homeTenant(database), 1);
    await expect(
      executeCommand(
        await callerOf(otherBranchUser, withAllocation),
        allocate(),
        allocateBody([lineId]),
      ),
    ).rejects.toMatchObject({ fields: [{ field: 'branch' }] });
    expect(await reservationsOfLine(lineId)).toEqual([]);
    expect(Number(await reservedAt(keyId))).toBe(0);
  });

  it('INV-M2-T23a TC2 reserves loose stock only and lists a roll as skipped in a handling unit', async () => {
    const unitPorts = {
      ...ports,
      trackingDefinitions: () => ({
        attributes: [],
        handlingUnitTypes: handlingUnitTypesPackSchema.parse({
          types: [{ key: 'type_roll', messageKey: 'pack.roll', maxContentKeys: 1 }],
        }).types,
      }),
    };
    const granted = new Set([
      'inventory.tracking-policy.save',
      'inventory.receipt.save',
      'inventory.unpack.save',
    ]);
    const itemId = await seedItem({ unit: 'KGM' });
    await runCommand(
      setTrackingDimensionsCommand,
      {
        commandId: uuidv7(),
        itemId,
        lotTracked: false,
        expiryRequired: false,
        handlingUnitTracked: true,
      },
      granted,
    );
    const store = await seedLocation('storage');
    const intoRoll = (code: string, value: string) =>
      runCommand(
        receiveStockCommand({ branchId: branchId(), ports: unitPorts }),
        {
          commandId: uuidv7(),
          businessDate: '2026-12-10',
          sourceDocument: null,
          lines: [
            {
              itemId,
              variantId: null,
              quantity: { value, unit: 'KGM' },
              toLocationId: store,
              handlingUnit: { code, typeKey: 'type_roll', parent: null },
            },
          ],
        },
        granted,
      );
    const rollKey = (await intoRoll('R1', '10')).data.lines[0]?.toStockKeyId ?? '';
    const secondRollKey = (await intoRoll('R2', '4')).data.lines[0]?.toStockKeyId ?? '';
    const unpacked = await runCommand(
      unpackCommand({ branchId: branchId(), ports: unitPorts }),
      {
        commandId: uuidv7(),
        businessDate: '2026-12-10',
        lines: [{ stockKeyId: secondRollKey, quantity: { value: '4', unit: 'KGM' } }],
      },
      granted,
    );
    const looseKey = unpacked.data.lines[0]?.toStockKeyId ?? '';
    const [lineId = ''] = await raise(itemId, '6');

    const proposal = await readAllocationProposal(
      stockReaderOf(database, clerk()),
      allocationPorts,
      { query: { requestLineIds: [lineId] }, today: '2026-12-11' },
    );
    expect(proposal.lines[0]?.skipped).toContainEqual(
      expect.objectContaining({ stockKeyId: rollKey, reason: 'in_handling_unit' }),
    );

    const { data: allocation } = await allocateAs([lineId]);

    const [allocated] = allocation.lines;
    expect(allocated?.taken).toEqual([
      expect.objectContaining({ stockKeyId: looseKey, quantity: { value: '4', unit: 'KGM' } }),
    ]);
    expect(allocated?.short).toEqual({ value: '2', unit: 'KGM' });
    expect(Number(await reservedAt(rollKey))).toBe(0);
  });
});
