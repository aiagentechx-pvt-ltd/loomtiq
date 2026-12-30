import { countingDatabase } from '@loomtiq/testing';
import { readGateVisit, readOnSiteVisits } from '../../application/read-gate-visit';
import { database, ExpectedReceipts, home, storeStop, storeVisit } from './gate-fixture';

const receipts = new ExpectedReceipts();
const GATE_IN_AT = new Date('2026-12-07T06:00:00.000Z');
const HELD_AT = new Date('2026-12-07T05:18:00.000Z');
const FORTY_TWO_MINUTES = 2520;

const reader = (db = database.app) => {
  const { user } = home();
  return {
    db,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { lookupExpectedReceipts: receipts.lookup },
  };
};

const stopAt = (stoppedAt: Date) =>
  storeStop(home().user, { branchId: home().branch.id, stoppedAt });

const visitFrom = (gateStopId?: string) =>
  storeVisit(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds: [receipts.add('submitted')],
    gateInAt: GATE_IN_AT,
    ...(gateStopId === undefined ? {} : { gateStopId }),
  });

describe('the stop of a visit', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2005 TC1 says why and how long the vehicle was held before its gate-in', async () => {
    const gateStopId = await stopAt(HELD_AT);

    const visit = await readGateVisit(reader(), await visitFrom(gateStopId));

    expect(visit.stop).toEqual({
      id: gateStopId,
      reasonCode: 'papers_missing',
      stoppedAt: HELD_AT.toISOString(),
      heldSeconds: FORTY_TWO_MINUTES,
    });
  });

  it('#2005 TC2 has no stop for a vehicle that was not held', async () => {
    expect((await readGateVisit(reader(), await visitFrom())).stop).toBeNull();
  });

  it('#2005 TC3 reads the stops of a page in one query', async () => {
    const counting = countingDatabase(database.appUrl, 1);
    const statementsOfPage = async () => {
      counting.reset();
      const { rows } = await readOnSiteVisits(reader(counting.db), home().branch.id, {});
      return { rows, statements: counting.statements() };
    };
    const stopIds = [await stopAt(HELD_AT), await stopAt(HELD_AT), await stopAt(HELD_AT)];
    const [firstStopId, ...otherStopIds] = stopIds;
    await visitFrom(firstStopId);
    const oneVisit = await statementsOfPage();
    for (const gateStopId of [...otherStopIds, ...Array<undefined>(7)]) {
      await visitFrom(gateStopId);
    }

    const tenVisits = await statementsOfPage();
    await counting.end();

    expect(tenVisits.rows).toHaveLength(10);
    expect(tenVisits.rows.flatMap((row) => row.stop?.id ?? []).sort()).toEqual([...stopIds].sort());
    expect(tenVisits.statements).toBe(oneVisit.statements);
  });

  it('#2005 TC4 counts no time when the clocks put the stop after the gate-in', async () => {
    const gateStopId = await stopAt(new Date(GATE_IN_AT.getTime() + 1000));

    expect((await readGateVisit(reader(), await visitFrom(gateStopId))).stop?.heldSeconds).toBe(0);
  });
});
