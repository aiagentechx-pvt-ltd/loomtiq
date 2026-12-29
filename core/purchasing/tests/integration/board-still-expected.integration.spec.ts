import { readInboundBoard } from '../../application/read-board';
import { findDeclaredLinesOf } from '../../infra/line-progress-facts';
import { createSeries, database, home, HOST_BUSINESS_DATE, readAs } from './command-fixture';
import { insertExpectedReceiptWithLines } from './parts-fixture';
import {
  boardRowOf,
  confirmCount,
  declareDelivery,
  parties,
  readerAtDesk,
  saveCount,
  type CountedLine,
} from './parts-desk';
import { insertDeclaredPackage } from './purchasing-fixtures';
import { confirmedBeforeParts } from './rest-fixture';
import { selectsRunBy } from './select-count';

const NOTHING_EXPECTED = {
  stillExpectedLineCount: 0,
  stillExpectedPackageCount: 0,
  stillExpectedSince: null,
};
const PAGE_SIZE = 50;

const homeWriter = () => ({ tenant: home().tenant, branchId: home().branch.id });

const keptOpen = (orderLineId: string, counted: string, quantity: string): CountedLine => ({
  orderLineId,
  counted,
  shorts: [{ quantity, disposition: 'keep_open' }],
});

/** Three lines with two declared packages each; the part brought the first and kept some of the others open. */
async function partReceived() {
  const { expectedReceiptId, orderLineIds } = await declareDelivery(['10', '10', '10']);
  const [first = '', second = '', third = ''] = orderLineIds;
  await readAs(home().user, async (tx) => {
    for (const line of await findDeclaredLinesOf(tx, expectedReceiptId)) {
      const declared = { expectedReceiptId, expectedReceiptLineId: line.id };
      await insertDeclaredPackage(tx, homeWriter(), declared);
      await insertDeclaredPackage(tx, homeWriter(), declared);
    }
  });
  const goodsReceiptId = await saveCount(expectedReceiptId, [
    { orderLineId: first, counted: '10' },
    keptOpen(second, '6', '4'),
    keptOpen(third, '5', '5'),
  ]);
  await confirmCount(goodsReceiptId);
  return { expectedReceiptId, second, third };
}

beforeEach(async () => {
  await database.reset();
  await createSeries(home());
});

describe('what is still expected on a board row', () => {
  it('#2106 TC1 counts the lines and packages of the rest, and says since when', async () => {
    const { expectedReceiptId } = await partReceived();

    expect(await boardRowOf(expectedReceiptId)).toMatchObject({
      stillExpectedLineCount: 2,
      stillExpectedPackageCount: 4,
      stillExpectedSince: HOST_BUSINESS_DATE,
    });
  });

  it('#2106 TC2 is empty before a part, once all came, and for a delivery confirmed before parts were kept', async () => {
    const { expectedReceiptId: untouched } = await declareDelivery(['86']);
    const { expectedReceiptId: complete, second, third } = await partReceived();
    const lastPart = await saveCount(complete, [
      { orderLineId: second, counted: '4' },
      { orderLineId: third, counted: '5' },
    ]);
    await confirmCount(lastPart);
    const beforeParts = await confirmedBeforeParts();

    for (const id of [untouched, complete, beforeParts]) {
      expect(await boardRowOf(id)).toMatchObject(NOTHING_EXPECTED);
    }
  });

  it('#2106 TC3 reads a full page with as many statements as one row', async () => {
    await partReceived();
    const readPage = () =>
      selectsRunBy((db) => readInboundBoard({ ...readerAtDesk(), db }, { pageSize: PAGE_SIZE }));
    const selectsForOne = await readPage();
    await readAs(home().user, async (tx) => {
      for (let count = 1; count < PAGE_SIZE; count += 1) {
        await insertExpectedReceiptWithLines(tx, homeWriter(), {
          supplierId: parties.supplierId,
          declared: ['86'],
        });
      }
    });

    expect((await readInboundBoard(readerAtDesk(), { pageSize: PAGE_SIZE })).rows).toHaveLength(
      PAGE_SIZE,
    );
    expect(await readPage()).toBe(selectsForOne);
  });

  it('#2106 TC4 stays while the next part is a draft', async () => {
    const { expectedReceiptId, second } = await partReceived();
    await saveCount(expectedReceiptId, [{ orderLineId: second, counted: '4' }]);

    expect(await boardRowOf(expectedReceiptId)).toMatchObject({
      stage: 'unloading',
      stillExpectedLineCount: 2,
      stillExpectedPackageCount: 4,
      stillExpectedSince: HOST_BUSINESS_DATE,
    });
  });

  it('#2106 TC5 gives a user of another branch no row', async () => {
    await partReceived();
    const [, elsewhere] = home().tenant.users.branch;
    if (!elsewhere) {
      throw new Error('the fixture needs a user of a second branch');
    }
    const { tenantId, id: userId, assignment } = elsewhere;

    const board = await readInboundBoard(
      { ...readerAtDesk(), auth: { tenantId, userId, assignment } },
      {},
    );

    expect(board.rows).toEqual([]);
  });
});
