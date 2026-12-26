import { findGateArrivals, findNewestGateStops } from '../../index';
import { database, home, readAs, storeGateOut, storeStop, storeVisit } from './gate-fixture';
import { gateIn, gateInBody, receipts, STOPPED_AT } from './let-in-fixture';

const MILLIS_PER_HOUR = 3_600_000;
const hoursAfterStop = (hours: number) => new Date(STOPPED_AT.getTime() + hours * MILLIS_PER_HOUR);

const stopOf = (
  receiptId: string,
  stop: { stoppedAt?: Date; status?: 'held' | 'turned_away'; branchId?: string } = {},
) =>
  storeStop(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds: [receiptId],
    stoppedAt: STOPPED_AT,
    ...stop,
  });

const visitOf = (receiptId: string, gateInAt: Date, gateStopId?: string) =>
  storeVisit(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds: [receiptId],
    gateInAt,
    ...(gateStopId === undefined ? {} : { gateStopId }),
  });

const newestStopOf = async (receiptId: string, user = home().user) =>
  (await readAs(user, (tx) => findNewestGateStops(tx, [receiptId]))).get(receiptId);

const arrivalOf = async (receiptId: string) =>
  (await readAs(home().user, (tx) => findGateArrivals(tx, [receiptId]))).get(receiptId);

describe('the newest stop of an expected receipt', () => {
  let receiptId: string;

  beforeEach(async () => {
    await database.reset();
    receiptId = receipts.add('submitted');
  });

  it('#2006 TC1 is the stop of a vehicle that is held', async () => {
    const gateStopId = await stopOf(receiptId);

    expect(await newestStopOf(receiptId)).toEqual({
      gateStopId,
      status: 'held',
      reasonCode: 'papers_missing',
      stoppedAt: STOPPED_AT,
      decidedAt: null,
    });
  });

  it('#2006 TC2 is the stop of a vehicle that was turned away, with its decision', async () => {
    await stopOf(receiptId, { status: 'turned_away' });

    expect(await newestStopOf(receiptId)).toMatchObject({
      status: 'turned_away',
      decidedAt: STOPPED_AT,
    });
  });

  it('#2006 TC3 is gone when the vehicle was let in, and the visit names the stop', async () => {
    const gateStopId = await stopOf(receiptId);
    await gateIn(gateInBody([receiptId], { gateStopId }));

    expect(await newestStopOf(receiptId)).toBeUndefined();
    expect((await arrivalOf(receiptId))?.letInFromStop).toEqual({
      gateStopId,
      reasonCode: 'papers_missing',
      stoppedAt: STOPPED_AT,
    });
  });

  it('#2006 TC3 is gone when the clocks put the gate-in before the stop it came from', async () => {
    const gateStopId = await stopOf(receiptId);
    await visitOf(receiptId, hoursAfterStop(-1), gateStopId);

    expect(await newestStopOf(receiptId)).toBeUndefined();
  });

  it('#2006 TC4 is gone after a later gate-in, also one that came from no stop', async () => {
    await stopOf(receiptId, { status: 'turned_away' });
    await visitOf(receiptId, hoursAfterStop(1));

    expect(await newestStopOf(receiptId)).toBeUndefined();
  });

  it('#2006 TC5 is the stop that follows a visit that has left', async () => {
    const visitId = await visitOf(receiptId, hoursAfterStop(-2));
    await storeGateOut(home().user, visitId, hoursAfterStop(-1));
    const gateStopId = await stopOf(receiptId);

    expect((await newestStopOf(receiptId))?.gateStopId).toBe(gateStopId);
  });

  it('#2006 TC6 is the newer of two stops', async () => {
    await stopOf(receiptId, { status: 'turned_away' });
    const gateStopId = await stopOf(receiptId, { stoppedAt: hoursAfterStop(1) });

    expect(await newestStopOf(receiptId)).toMatchObject({ gateStopId, status: 'held' });
  });

  it('#2006 TC7 leaves the stop of an arrival null when the vehicle was not held', async () => {
    await visitOf(receiptId, STOPPED_AT);

    expect((await arrivalOf(receiptId))?.letInFromStop).toBeNull();
  });

  it('#2006 TC8 is not shown to a person of another branch', async () => {
    await stopOf(receiptId, { branchId: home().otherBranch.id });

    expect(await newestStopOf(receiptId, home().tenant.users.branch[0])).toBeUndefined();
    expect(await newestStopOf(receiptId)).toBeDefined();
  });
});
