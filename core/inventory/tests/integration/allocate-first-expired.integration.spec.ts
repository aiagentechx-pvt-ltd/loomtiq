import type { AllocationProposal } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  allocateCommand,
  readAllocationBoard,
  readAllocationProposal,
  receiveStockCommand,
  setTrackingDimensionsCommand,
  type AllocateFactoryInput,
  type AllocationPolicyPack,
} from '../../index';
import { allocationPorts, raise, receive } from './allocation-fixtures';
import { TODAY, YESTERDAY } from './expired-stock-fixtures';
import {
  FIXTURE_TODAY,
  branchId,
  callerOf,
  clerk,
  ports,
  qty,
  runCommand,
  seedItem,
  seedLocation,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { stockReadPorts, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const REQUEST_DATE = '2026-12-10';

const firstExpired: AllocationPolicyPack = {
  defaultPolicyId: 'policy_b',
  policies: [
    {
      id: 'policy_b',
      version: 1,
      messageKey: 'inventory.allocation.policy.policyB',
      consistency: 'none',
      order: ['first_expired', 'first_in'],
    },
  ],
};

const firstExpiredPorts: AllocateFactoryInput['ports'] = {
  ...allocationPorts,
  allocationPolicy: () => firstExpired,
  branchToday: async () => TODAY,
};

async function lotTrackedItem(): Promise<string> {
  const itemId = await seedItem({ unit: 'KGM' });
  await runCommand(setTrackingDimensionsCommand, {
    commandId: uuidv7(),
    itemId,
    lotTracked: true,
    expiryRequired: false,
    handlingUnitTracked: false,
  });
  return itemId;
}

/** Receives ten kilograms of the item in one lot, long before the lot expires. */
async function receiveInLot(itemId: string, code: string, expiryDate: string | null) {
  const { data: received } = await runCommand(
    receiveStockCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: FIXTURE_TODAY,
      sourceDocument: null,
      lines: [
        {
          itemId,
          variantId: null,
          quantity: qty('10', 'KGM'),
          toLocationId: await seedLocation('storage'),
          lot: { code, expiryDate },
        },
      ],
    },
  );
  return received.lines[0]?.toStockKeyId;
}

async function allocate(requestLineIds: readonly string[], withPorts = firstExpiredPorts) {
  const { data: allocation } = await executeCommand(
    await callerOf(clerk(), new Set(['inventory.allocation.save'])),
    allocateCommand({ branchId: branchId(), ports: withPorts }),
    { commandId: uuidv7(), businessDate: TODAY, requestLineIds },
  );
  return allocation.lines.flatMap((line) => line.taken.map((taken) => taken.stockKeyId));
}

function propose(requestLineIds: readonly string[]): Promise<AllocationProposal> {
  return readAllocationProposal(stockReaderOf(database, clerk()), firstExpiredPorts, {
    query: { requestLineIds },
    today: TODAY,
  });
}

describe('allocation of stock that expires', () => {
  beforeAll(seedMaterialRequestSeries);

  it('#1548 TC1 holds the lot that expires first, although it came in last', async () => {
    const itemId = await lotTrackedItem();
    await receiveInLot(itemId, 'UNDATED', null);
    await receiveInLot(itemId, 'MARCH', '2027-03-01');
    const january = await receiveInLot(itemId, 'JANUARY', '2027-01-01');
    const { lineIds } = await raise([{ itemId, value: '10' }]);

    expect(await allocate(lineIds)).toEqual([january]);
  });

  it('#1548 TC4 skips stock that expires before the day it is needed', async () => {
    const itemId = await lotTrackedItem();
    const validToday = await receiveInLot(itemId, 'L1', '2027-01-15');
    const { lineIds } = await raise([{ itemId, value: '10' }], '2027-02-01');

    const proposal = await propose(lineIds);

    expect(proposal.lines[0]?.skipped).toEqual([
      expect.objectContaining({ stockKeyId: validToday, reason: 'expired' }),
    ]);
    expect(await allocate(lineIds)).toEqual([]);
  });

  it('#1548 TC5 judges a request whose day has passed on the date at the branch', async () => {
    const itemId = await lotTrackedItem();
    const expired = await receiveInLot(itemId, 'L1', YESTERDAY);
    const lastDay = await receiveInLot(itemId, 'L2', TODAY);
    const { lineIds } = await raise([{ itemId, value: '20' }], '2026-12-15');

    const proposal = await propose(lineIds);

    expect(proposal.lines[0]?.skipped).toEqual([
      expect.objectContaining({ stockKeyId: expired, reason: 'expired' }),
    ]);
    expect(await allocate(lineIds)).toEqual([lastDay]);
  });

  it('#1548 TC6 a first-in policy keeps its order for undated stock and asks for no date', async () => {
    const branchToday = vi.fn(async () => TODAY);
    const itemId = await lotTrackedItem();
    const older = await receiveInLot(itemId, 'L2', null);
    await receiveInLot(itemId, 'L1', null);
    const { lineIds } = await raise([{ itemId, value: '10' }]);

    expect(await allocate(lineIds, { ...allocationPorts, branchToday })).toEqual([older]);
    expect(branchToday).not.toHaveBeenCalled();
  });

  it('#1548 TC7 the allocation board counts undated stock with and without a lot alike', async () => {
    const inLot = await lotTrackedItem();
    await receiveInLot(inLot, 'L1', null);
    const loose = await seedItem({ unit: 'KGM' });
    await receive(loose, '10');
    const { lineIds } = await raise([
      { itemId: inLot, value: '6' },
      { itemId: loose, value: '6' },
    ]);

    const board = await readAllocationBoard(stockReaderOf(database, clerk()), stockReadPorts(), {
      businessDate: REQUEST_DATE,
      query: { window: 'next_7_days', pageSize: 100 },
    });

    const figures = board.rows
      .filter((row) => lineIds.includes(row.requestLineId))
      .map(({ coverage, availableToAllocate, waitingOnInspection, gap }) => ({
        coverage,
        availableToAllocate,
        waitingOnInspection,
        gap,
      }));
    const free = {
      coverage: 'can_allocate',
      availableToAllocate: qty('6', 'KGM'),
      waitingOnInspection: qty('0', 'KGM'),
      gap: qty('0', 'KGM'),
    };
    expect(figures).toEqual([free, free]);
  });
});
