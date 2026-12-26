import { uuidv7 } from '@loomtiq/db';
import { findGateArrivals, findGateVisitsOfReceipts } from '../../index';
import { database, home, readAs, storeGateOut, storeVisit } from './gate-fixture';

const morning = new Date('2026-12-07T04:00:00.000Z');
const firstGateOut = new Date('2026-12-07T06:00:00.000Z');
const evening = new Date('2026-12-07T15:00:00.000Z');

function visitAt(gateInAt: Date, expectedReceiptIds: string[], branchId = home().branch.id) {
  return storeVisit(home().user, { branchId, expectedReceiptIds, gateInAt });
}

/** A delivery in two parts: the first vehicle has left before the second comes in. */
async function twoVisitsOf(expectedReceiptId: string, secondGateInAt: Date) {
  const first = await visitAt(morning, [expectedReceiptId]);
  await storeGateOut(home().user, first, firstGateOut);
  const second = await visitAt(secondGateInAt, [expectedReceiptId]);
  return { first, second };
}

function visitsOf(ids: readonly string[], user = home().user) {
  return readAs(user, (tx) => findGateVisitsOfReceipts(tx, ids));
}

describe('every gate visit of an expected receipt', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2007 TC1 lists both visits, the first one first, each with its gate-in and gate-out', async () => {
    const id = uuidv7();
    const { first, second } = await twoVisitsOf(id, evening);

    const visits = await visitsOf([id]);

    expect(visits.get(id)).toEqual([
      { gateVisitId: first, gateInAt: morning, gateOutAt: firstGateOut, expectedReceiptIds: [id] },
      { gateVisitId: second, gateInAt: evening, gateOutAt: null, expectedReceiptIds: [id] },
    ]);
  });

  it('#2007 TC2 lists every expected receipt of the visit when one of them is asked', async () => {
    const [asked, sibling] = [uuidv7(), uuidv7()];
    await visitAt(morning, [asked, sibling]);

    const visits = await visitsOf([asked]);

    expect([...visits.keys()]).toEqual([asked]);
    expect([...(visits.get(asked)?.[0]?.expectedReceiptIds ?? [])].sort()).toEqual(
      [asked, sibling].sort(),
    );
  });

  it('#2007 TC3 lists the smaller visit id first when two gate-ins share an instant', async () => {
    const id = uuidv7();
    const { first, second } = await twoVisitsOf(id, morning);

    const visits = await visitsOf([id]);

    expect(visits.get(id)?.map((visit) => visit.gateVisitId)).toEqual([first, second].sort());
  });

  it('#2007 TC4 leaves out a receipt with no visit', async () => {
    expect((await visitsOf([uuidv7()])).size).toBe(0);
  });

  it('#2007 TC5 leaves out a receipt of a branch outside the caller scope', async () => {
    const [own, elsewhere] = [uuidv7(), uuidv7()];
    await visitAt(morning, [own]);
    await visitAt(morning, [elsewhere], home().otherBranch.id);
    const branchUser = home().tenant.users.branch[0];
    if (!branchUser) {
      throw new Error('the fixture needs a user of the first branch');
    }

    const visits = await visitsOf([own, elsewhere], branchUser);

    expect([...visits.keys()]).toEqual([own]);
  });

  it('#2007 TC6 reads ten expected receipts with one query', async () => {
    const ids = Array.from({ length: 10 }, () => uuidv7());
    await visitAt(morning, ids);

    const selects = await readAs(home().user, async (tx) => {
      const select = vi.spyOn(tx, 'select');
      const visits = await findGateVisitsOfReceipts(tx, ids);
      expect(visits.size).toBe(ids.length);
      return select.mock.calls.length;
    });

    expect(selects).toBe(1);
  });

  it('#2007 TC7 leaves the arrival read with the newest visit only', async () => {
    const id = uuidv7();
    const { second } = await twoVisitsOf(id, evening);

    const arrivals = await readAs(home().user, (tx) => findGateArrivals(tx, [id]));

    expect(arrivals.get(id)).toEqual({
      gateVisitId: second,
      gateInAt: evening,
      gateOutAt: null,
      expectedReceiptIds: [id],
      letInFromStop: null,
    });
  });
});
