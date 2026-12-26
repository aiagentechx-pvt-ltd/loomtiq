import { gateStopErrors } from '@loomtiq/contracts';
import { countingDatabase } from '@loomtiq/testing';
import { ALL_KEYS, callerWith, database, home, storeStop } from './gate-fixture';
import {
  gateIn,
  gateInBody,
  gateInOutcome,
  heldStop,
  receipts,
  RECORDED,
  STOPPED_AT,
  storedVisits,
} from './let-in-fixture';
import { storedStops } from './stop-fixture';

const HELD = gateStopErrors.expectedReceiptHeld.code;
const MOST_RECEIPTS = 10;

const heldCount = async () => (await storedStops()).filter((stop) => stop.status === 'held').length;

describe('gate-in of an expected receipt that is held', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#2003 TC1 refuses a gate-in that passes the hold by', async () => {
    const held = receipts.add('submitted');
    await heldStop([held]);

    await expect(gateIn(gateInBody([receipts.add('submitted'), held]))).rejects.toMatchObject({
      fields: [{ field: 'expectedReceiptIds', message: expect.stringContaining(held) }],
    });

    expect(await gateInOutcome(gateInBody([held]))).toBe(HELD);
    expect(await storedVisits()).toEqual([]);
    expect(await heldCount()).toBe(1);
  });

  it('#2003 TC2 refuses a receipt that is held on another vehicle than the one let in', async () => {
    const [heldElsewhere, own] = [receipts.add('submitted'), receipts.add('submitted')];
    await heldStop([heldElsewhere]);
    const gateStopId = await heldStop([own]);

    expect(await gateInOutcome(gateInBody([own, heldElsewhere], { gateStopId }))).toBe(HELD);
    expect(await storedVisits()).toEqual([]);
    expect(await heldCount()).toBe(2);
  });

  it('#2003 TC3 accepts a receipt that was never held, and one that was turned away', async () => {
    const [neverHeld, turnedAway] = [receipts.add('submitted'), receipts.add('submitted')];
    await storeStop(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [turnedAway],
      stoppedAt: STOPPED_AT,
      status: 'turned_away',
    });

    expect(await gateInOutcome(gateInBody([neverHeld, turnedAway]))).toBe(RECORDED);
  });

  it('#2003 TC4 accepts the held receipt when the gate-in names its stop', async () => {
    const held = receipts.add('submitted');
    const gateStopId = await heldStop([held]);

    expect(await gateInOutcome(gateInBody([held], { gateStopId }))).toBe(RECORDED);
  });

  it('#2003 TC5 sends as many statements for ten receipts as for one', async () => {
    const counting = countingDatabase(database.appUrl, 1);
    const statementsFor = async (receiptCount: number) => {
      const ids = Array.from({ length: receiptCount }, () => receipts.add('submitted'));
      const caller = { ...(await callerWith(home().user)), db: counting.db };
      counting.reset();
      await gateIn(gateInBody(ids, { vehicleRef: `TRK-${receiptCount}` }), ALL_KEYS, caller);
      return counting.statements();
    };

    const forOne = await statementsFor(1);
    expect(await statementsFor(MOST_RECEIPTS)).toBe(forOne);
    await counting.end();
  });
});
