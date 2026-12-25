import { uuidv7 } from '@loomtiq/db';
import { asUser, countingDatabase, useTestDatabase } from '@loomtiq/testing';
import { deriveCommandId, executeCommand } from '@loomtiq/write';
import {
  allocateCommand,
  issueAgainstRequestCommand,
  readOpenHoldsOfRequest,
  type OpenHold,
} from '../../index';
import { allocate, allocationPorts, raise, receive } from './allocation-fixtures';
import {
  branchId,
  callerOf,
  clerk,
  ports,
  seedItem,
  seedMaterialRequestSeries,
  useFixtureDatabase,
} from './inventory-fixtures';
import { runTogether } from './meet-between-postings';

const database = useTestDatabase();
useFixtureDatabase(database);

const BUSINESS_DATE = '2026-12-11';

/** A request for 4 kg of each of so many items, held in full, with the stock it is held on. */
async function heldRequest(lineCount: number) {
  const lines: { itemId: string; value: string }[] = [];
  const stockKeyIds: string[] = [];
  for (let made = 0; made < lineCount; made += 1) {
    const itemId = await seedItem({ unit: 'KGM' });
    stockKeyIds.push(await receive(itemId, '10'));
    lines.push({ itemId, value: '4' });
  }
  const { requestId, lineIds } = await raise(lines);
  return { requestId, lineIds, stockKeyIds, reservationIds: await allocate(lineIds) };
}

async function issue(materialRequestId: string, lines: readonly (readonly [string, string])[]) {
  await executeCommand(
    await callerOf(clerk(), new Set(['inventory.issue-production.save'])),
    issueAgainstRequestCommand({ branchId: branchId(), ports }),
    {
      commandId: uuidv7(),
      businessDate: BUSINESS_DATE,
      materialRequestId,
      lines: lines.map(([reservationId, value]) => ({
        reservationId,
        quantity: { value, unit: 'KGM' },
      })),
    },
  );
}

const holdsOf = (materialRequestId: string, heldBranchId = branchId(), from = database) =>
  asUser(from, clerk(), (tx) =>
    readOpenHoldsOfRequest(tx, { materialRequestId, branchId: heldBranchId }),
  );

describe('open holds of a request', () => {
  beforeAll(seedMaterialRequestSeries);

  it('#1898 TC1 answers what is still held on each stock, without a hold that is used up', async () => {
    const { requestId, lineIds, stockKeyIds, reservationIds } = await heldRequest(3);
    const [whole = '', part = '', usedUp = ''] = reservationIds;
    await issue(requestId, [
      [part, '1.25'],
      [usedUp, '4'],
    ]);

    const holds = await holdsOf(requestId);

    const baseUnitId = expect.any(String);
    expect(holds).toEqual([
      {
        reservationId: whole,
        requestLineId: lineIds[0],
        stockKeyId: stockKeyIds[0],
        heldBase: '4',
        baseUnitId,
      },
      {
        reservationId: part,
        requestLineId: lineIds[1],
        stockKeyId: stockKeyIds[1],
        heldBase: '2.75',
        baseUnitId,
      },
    ]);
  });

  it('#1898 TC2 answers a hold that the same transaction made', async () => {
    const itemId = await seedItem({ unit: 'KGM' });
    const stockKeyId = await receive(itemId, '10');
    const { requestId, lineIds } = await raise([{ itemId, value: '4' }]);
    const commandId = uuidv7();
    let seen: readonly OpenHold[] = [];

    await runTogether(
      commandId,
      async (session) => {
        await session.executeNested(
          allocateCommand({ branchId: branchId(), ports: allocationPorts }),
          {
            commandId: deriveCommandId(commandId, 'hold'),
            businessDate: BUSINESS_DATE,
            requestLineIds: lineIds,
          },
        );
        seen = await readOpenHoldsOfRequest(session.tx, {
          materialRequestId: requestId,
          branchId: branchId(),
        });
      },
      new Set(['inventory.allocation.save']),
    );

    expect(seen).toMatchObject([{ stockKeyId, requestLineId: lineIds[0] }]);
  });

  it('#1898 TC3 answers nothing for a request of another branch or an unknown one', async () => {
    const { requestId } = await heldRequest(1);

    expect(await holdsOf(requestId, branchId(1))).toEqual([]);
    expect(await holdsOf(uuidv7())).toEqual([]);
  });

  it('#1898 TC7 sends one statement, however many holds there are', async () => {
    const { requestId } = await heldRequest(3);
    const counting = countingDatabase(database.appUrl, 1);
    const countedDatabase = { ...database, app: counting.db };
    try {
      await asUser(countedDatabase, clerk(), () => Promise.resolve());
      const withoutRead = counting.statements();
      counting.reset();

      expect(await holdsOf(requestId, branchId(), countedDatabase)).toHaveLength(3);

      expect(counting.statements()).toBe(withoutRead + 1);
    } finally {
      await counting.end();
    }
  });
});
