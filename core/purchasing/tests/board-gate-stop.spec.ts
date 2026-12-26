import type { AppDatabase } from '@loomtiq/db';
import { gateStopsOf } from '../application/gate-stop-summary';
import type { NewestGateStop } from '../application/ports';

// The port is a stand-in, so the read never touches the database.
const noDatabase = {} as AppDatabase;

const STOPPED_ID = '0199b2a0-7c31-7abc-8def-00000000000a';
const OTHER_ID = '0199b2a0-7c31-7abc-8def-00000000000b';
const PAGE_SIZE = 50;

const heldStop: NewestGateStop = {
  gateStopId: '0199b2a0-7c31-7abc-8def-000000000201',
  status: 'held',
  reasonCode: 'papers_missing',
  stoppedAt: new Date('2026-12-07T08:00:00Z'),
  decidedAt: null,
};

/** Gate's answer: one receipt of the page was stopped. */
function oneStopped() {
  return vi.fn(() => Promise.resolve(new Map([[STOPPED_ID, heldStop]])));
}

describe('gate stops of the inbound board', () => {
  it('#2008 TC1 gives the held stop of the row that has one, with its reason in words', async () => {
    const stops = await gateStopsOf(
      {
        findNewestGateStops: oneStopped(),
        gateStopReasonLabels: new Map([['papers_missing', 'Papers missing']]),
      },
      noDatabase,
      [STOPPED_ID, OTHER_ID],
    );

    expect(stops.get(STOPPED_ID)).toEqual({
      gateStopId: heldStop.gateStopId,
      status: 'held',
      reasonCode: 'papers_missing',
      reasonLabel: 'Papers missing',
      stoppedAt: '2026-12-07T08:00:00.000Z',
      decidedAt: null,
    });
    expect(stops.has(OTHER_ID)).toBe(false);
  });

  it('#2008 TC2 gives no stop when the host has no gate stops', async () => {
    expect((await gateStopsOf({}, noDatabase, [STOPPED_ID])).size).toBe(0);
  });

  it('#2008 TC3 gives no words for a reason the edition does not name', async () => {
    const stops = await gateStopsOf(
      { findNewestGateStops: oneStopped(), gateStopReasonLabels: new Map() },
      noDatabase,
      [STOPPED_ID],
    );

    expect(stops.get(STOPPED_ID)).toMatchObject({
      reasonCode: 'papers_missing',
      reasonLabel: null,
    });
  });

  it('#2008 TC4 asks gate once for a page of 50 rows', async () => {
    const findNewestGateStops = oneStopped();
    const page = Array.from({ length: PAGE_SIZE }, (_, index) => `receipt-${index}`);

    await gateStopsOf({ findNewestGateStops }, noDatabase, page);

    expect(findNewestGateStops).toHaveBeenCalledExactlyOnceWith(noDatabase, page);
  });
});
