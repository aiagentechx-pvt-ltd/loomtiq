import { uuidv7 } from '@loomtiq/db';
import { findGateArrivals } from '../../index';
import { database, home, readAs, storeGateOut, storeVisit } from './gate-fixture';

const morning = new Date('2026-12-07T04:00:00.000Z');
const evening = new Date('2026-12-07T15:00:00.000Z');

function arrivalsFor(ids: readonly string[]) {
  return readAs(home().user, (tx) => findGateArrivals(tx, ids));
}

describe('gate arrivals', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#116 TC10 gives the visit, its gate-in, no gate-out and every receipt of it', async () => {
    const [first, second, none] = [uuidv7(), uuidv7(), uuidv7()];
    const gateVisitId = await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [first, second],
      gateInAt: morning,
    });

    const arrivals = await arrivalsFor([first, none]);

    expect([...arrivals.keys()]).toEqual([first]);
    const arrival = arrivals.get(first);
    expect(arrival).toMatchObject({ gateVisitId, gateInAt: morning, gateOutAt: null });
    expect([...(arrival?.expectedReceiptIds ?? [])].sort()).toEqual([first, second].sort());
  });

  it('#116 TC10 gives the newest visit when the first one has left', async () => {
    const id = uuidv7();
    const gateOutAt = new Date('2026-12-07T06:00:00.000Z');
    const firstVisit = await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [id],
      gateInAt: morning,
    });
    await storeGateOut(home().user, firstVisit, gateOutAt);
    const secondVisit = await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [id],
      gateInAt: evening,
    });

    const arrival = (await arrivalsFor([id])).get(id);

    expect(arrival).toMatchObject({ gateVisitId: secondVisit, gateInAt: evening, gateOutAt: null });
  });

  it('#116 TC10 shows the gate-out of a visit that has left', async () => {
    const id = uuidv7();
    const gateOutAt = new Date('2026-12-07T06:00:00.000Z');
    const visit = await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [id],
      gateInAt: morning,
    });
    await storeGateOut(home().user, visit, gateOutAt);

    const arrival = (await arrivalsFor([id])).get(id);

    expect(arrival).toMatchObject({ gateVisitId: visit, gateOutAt });
  });

  it('#116 TC11 reads many expected receipts with one query', async () => {
    const ids = [uuidv7(), uuidv7(), uuidv7()];
    await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: ids,
      gateInAt: morning,
    });

    const selects = await readAs(home().user, async (tx) => {
      const select = vi.spyOn(tx, 'select');
      const arrivals = await findGateArrivals(tx, ids);
      expect(arrivals.size).toBe(ids.length);
      return select.mock.calls.length;
    });

    expect(selects).toBe(1);
  });
});
