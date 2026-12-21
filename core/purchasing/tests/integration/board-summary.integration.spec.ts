import { uuidv7 } from '@loomtiq/db';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  confirmGoodsReceiptCommand,
  discardGoodsReceiptDraftCommand,
  saveGoodsReceiptDraftCommand,
} from '../../index';
import { boundsOf } from '../../application/arrival-window';
import { readInboundSummary } from '../../application/read-board-summary';
import { countBoardReceipts } from '../../infra/read-queries';
import {
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  readAs,
  readerFor,
} from './command-fixture';
import {
  draftBody,
  ORDERED_QUANTITIES,
  placeOrder,
  submitExpected,
  type Parties,
} from './receiving-fixture';

const BUSINESS_DATE = '2026-12-10';
const OVERDUE_DATE = '2026-12-01';
const POOL_SIZE = 2;
const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

const onBusinessDate = () => Promise.resolve(BUSINESS_DATE);

async function startReceiving(lineIds: string[], expectedReceiptId: string) {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const saved = await executeCommand(
    caller,
    saveGoodsReceiptDraftCommand(options),
    draftBody(parties, lineIds, { expectedReceiptId }),
  );
  const finish = {
    commandId: uuidv7(),
    businessDate: BUSINESS_DATE,
    goodsReceiptId: saved.data.goodsReceiptId,
    expectedVersion: 1,
  };
  return {
    confirm: () => executeCommand(caller, confirmGoodsReceiptCommand(options), finish),
    discard: () =>
      executeCommand(caller, discardGoodsReceiptDraftCommand(options), {
        ...finish,
        reason: 'Counted at the wrong dock.',
      }),
  };
}

describe('inbound summary', () => {
  let counting: CountingDatabase;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    counting = countingDatabase(database.appUrl, POOL_SIZE);
  });

  afterEach(async () => {
    await counting.end();
  });

  it('PERF-T09 TC1 the inbound summary counts its tiles in one statement', async () => {
    const lineIds = await placeOrder(directory, parties);
    await submitExpected(directory, parties, { lineIds, arrival: BUSINESS_DATE });
    await submitExpected(directory, parties, { lineIds, arrival: OVERDUE_DATE });
    const unloading = await submitExpected(directory, parties, { lineIds, arrival: OVERDUE_DATE });
    await startReceiving(lineIds, unloading);
    const ownLineIds = await placeOrder(directory, parties);
    const confirmed = await submitExpected(directory, parties, {
      lineIds: ownLineIds,
      arrival: BUSINESS_DATE,
      quantities: ORDERED_QUANTITIES,
    });
    await (await startReceiving(ownLineIds, confirmed)).confirm();
    const discardedOnly = await submitExpected(directory, parties, {
      lineIds,
      arrival: OVERDUE_DATE,
    });
    await (await startReceiving(lineIds, discardedOnly)).discard();

    const today = boundsOf('today', BUSINESS_DATE);
    const overdue = boundsOf('overdue', BUSINESS_DATE);
    const countedOneByOne = await readAs(home().user, async (tx) => ({
      expectedToday: await countBoardReceipts(tx, { stages: ['expected'], ...today }),
      overdue: await countBoardReceipts(tx, { stages: ['expected'], ...overdue }),
      unloading: await countBoardReceipts(tx, { stages: ['unloading'] }),
    }));
    const caller = { ...readerFor(home().user, directory, onBusinessDate), db: counting.db };
    counting.reset();
    await withScopedTransaction(counting.db, caller.auth, caller.resolver, () => Promise.resolve());
    const scopeStatements = counting.statements();

    counting.reset();
    const summary = await readInboundSummary(caller);

    expect(summary).toMatchObject({ businessDate: BUSINESS_DATE, ...countedOneByOne });
    expect(countedOneByOne).toEqual({ expectedToday: 1, overdue: 2, unloading: 1 });
    expect(counting.statements()).toBe(scopeStatements + 1);
  });
});
