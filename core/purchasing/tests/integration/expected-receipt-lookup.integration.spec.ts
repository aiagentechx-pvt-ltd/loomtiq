import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { readPackingListDocument } from '../../application/packing-list-document';
import { readExpectedReceiptsByIds } from '../../index';
import { expectedReceipt } from '../../infra/schema';
import { createSeries, database, Directory, home, readAs, readerFor } from './command-fixture';
import { placeOrder, submitExpected, type Parties } from './receiving-fixture';

const directory = new Directory();
const parties: Parties = {
  supplierId: directory.add('SUP-1'),
  itemId: directory.add('ITEM-1'),
  locationId: directory.add('RECV-1'),
};

async function twoSubmitted(): Promise<[string, string]> {
  const lineIds = await placeOrder(directory, parties);
  const first = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-05' });
  const second = await submitExpected(directory, parties, { lineIds, arrival: '2026-12-06' });
  return [first, second];
}

describe('expected receipt lookup', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#115 TC1 returns number, supplier, status and branch, and leaves out an unknown id', async () => {
    const [first, second] = await twoSubmitted();
    const found = await readAs(home().user, (tx) =>
      readExpectedReceiptsByIds(tx, [first, second, uuidv7()]),
    );
    expect(found.map((entry) => entry.id).sort()).toEqual([first, second].sort());
    for (const entry of found) {
      expect(entry).toMatchObject({
        number: expect.stringMatching(/^ER-/),
        supplierId: parties.supplierId,
        status: 'submitted',
        branchId: home().branch.id,
      });
    }
  });

  it('#115 TC2 runs the same number of queries for one id and for twenty', async () => {
    const [first] = await twoSubmitted();
    await readAs(home().user, async (tx) => {
      const selectSpy = vi.spyOn(tx, 'select');
      await readExpectedReceiptsByIds(tx, [first]);
      const queriesForOne = selectSpy.mock.calls.length;
      selectSpy.mockClear();
      await readExpectedReceiptsByIds(
        tx,
        Array.from({ length: 20 }, () => uuidv7()),
      );
      expect(selectSpy).toHaveBeenCalledTimes(queriesForOne);
    });
  });

  it('#115 TC3 hides the expected receipts of another tenant', async () => {
    const [first] = await twoSubmitted();
    const stranger = database.fixture.tenants[1]?.users.corporate;
    if (!stranger) {
      throw new Error('the fixture needs a second tenant');
    }
    const found = await readAs(stranger, (tx) => readExpectedReceiptsByIds(tx, [first]));
    expect(found).toEqual([]);
  });

  it.each(['submitted', 'received'])(
    '#2086 TC5 finds the receipt of a packing list that is sent again while it is %s',
    async (status) => {
      const lineIds = await placeOrder(directory, parties);
      const supplierDocumentRef = 'PL-1';
      const id = await submitExpected(directory, parties, {
        lineIds,
        arrival: '2026-12-05',
        supplierDocumentRef,
      });
      await readAs(home().user, (tx) =>
        tx.update(expectedReceipt).set({ status }).where(eq(expectedReceipt.id, id)),
      );

      const document = await readPackingListDocument(readerFor(home().user, directory), {
        supplierId: parties.supplierId,
        branchId: home().branch.id,
        replaces: null,
        documentNumbers: [supplierDocumentRef],
        dates: { documentDate: '2026-12-01', expectedArrivalDate: '2026-12-05' },
      });
      expect(document.liveReceipt).toMatchObject({ id, status });
    },
  );

  it('#115 TC4 hides the expected receipts of a branch outside the caller scope', async () => {
    const [first] = await twoSubmitted();
    const elsewhere = home().tenant.users.branch[1];
    if (!elsewhere) {
      throw new Error('the fixture needs a second branch user');
    }
    const found = await readAs(elsewhere, (tx) => readExpectedReceiptsByIds(tx, [first]));
    expect(found).toEqual([]);
  });
});
