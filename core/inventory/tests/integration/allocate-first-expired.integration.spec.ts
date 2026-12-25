import type { AllocationProposal } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  allocateCommand,
  readAllocationBoard,
  readAllocationProposal,
  type AllocateFactoryInput,
  type AllocationPolicyPack,
} from '../../index';
import { allocationPorts, raise, receive } from './allocation-fixtures';
import { TODAY, YESTERDAY, receiveInLot, seedLotTrackedItem } from './expired-stock-fixtures';
import {
  branchId,
  callerOf,
  clerk,
  qty,
  seedItem,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { countingReaderOf, stockReadPorts, stockReaderOf } from './stock-read-fixture';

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
    const itemId = await seedLotTrackedItem();
    await receiveInLot({ itemId, code: 'UNDATED', expiryDate: null });
    await receiveInLot({ itemId, code: 'MARCH', expiryDate: '2027-03-01' });
    const january = await receiveInLot({ itemId, code: 'JANUARY', expiryDate: '2027-01-01' });
    const { lineIds } = await raise([{ itemId, value: '10' }]);

    expect(await allocate(lineIds)).toEqual([january]);
  });

  it('#1548 TC4 skips stock that expires before the day it is needed', async () => {
    const itemId = await seedLotTrackedItem();
    const validToday = await receiveInLot({ itemId, code: 'L1', expiryDate: '2027-01-15' });
    const { lineIds } = await raise([{ itemId, value: '10' }], '2027-02-01');

    const proposal = await propose(lineIds);

    expect(proposal.lines[0]?.skipped).toEqual([
      expect.objectContaining({ stockKeyId: validToday, reason: 'expired' }),
    ]);
    expect(await allocate(lineIds)).toEqual([]);
  });

  it('#1548 TC5 judges a request whose day has passed on the date at the branch', async () => {
    const itemId = await seedLotTrackedItem();
    const expired = await receiveInLot({ itemId, code: 'L1', expiryDate: YESTERDAY });
    const lastDay = await receiveInLot({ itemId, code: 'L2', expiryDate: TODAY });
    const { lineIds } = await raise([{ itemId, value: '20' }], '2026-12-15');

    const proposal = await propose(lineIds);

    expect(proposal.lines[0]?.skipped).toEqual([
      expect.objectContaining({ stockKeyId: expired, reason: 'expired' }),
    ]);
    expect(await allocate(lineIds)).toEqual([lastDay]);
  });

  it('#1548 TC6 a first-in policy keeps its order for undated stock and asks for no date', async () => {
    const branchToday = vi.fn(async () => TODAY);
    const itemId = await seedLotTrackedItem();
    const older = await receiveInLot({ itemId, code: 'L2', expiryDate: null });
    await receiveInLot({ itemId, code: 'L1', expiryDate: null });
    const { lineIds } = await raise([{ itemId, value: '10' }]);

    expect(await allocate(lineIds, { ...allocationPorts, branchToday })).toEqual([older]);
    expect(branchToday).not.toHaveBeenCalled();
  });

  it('#1548 TC6 reads the lots of all lines in one statement, and none for stock without a lot', async () => {
    const loose = await seedItem({ unit: 'KGM' });
    await receive(loose, '10');
    const dated = [await seedLotTrackedItem(), await seedLotTrackedItem()];
    for (const itemId of dated) {
      await receiveInLot({ itemId, code: 'L1', expiryDate: '2027-01-01' });
    }
    const ofLoose = await raise([{ itemId: loose, value: '1' }]);
    const ofDated = await raise(dated.map((itemId) => ({ itemId, value: '1' })));
    const counting = countingReaderOf(database, clerk());
    async function statementsToPropose(requestLineIds: readonly string[]): Promise<number> {
      const before = counting.statements();
      const request = { query: { requestLineIds }, today: TODAY };
      await readAllocationProposal(counting.reader, firstExpiredPorts, request);
      return counting.statements() - before;
    }

    try {
      const withoutLot = await statementsToPropose(ofLoose.lineIds);
      expect(await statementsToPropose(ofDated.lineIds.slice(0, 1))).toBe(withoutLot + 1);
      expect(await statementsToPropose(ofDated.lineIds)).toBe(withoutLot + 1);
    } finally {
      await counting.end();
    }
  });

  it('#1548 TC7 the allocation board counts undated stock with and without a lot alike', async () => {
    const inLot = await seedLotTrackedItem();
    await receiveInLot({ itemId: inLot, code: 'L1', expiryDate: null });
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
