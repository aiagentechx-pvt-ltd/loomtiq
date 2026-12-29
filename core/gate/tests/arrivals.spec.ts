import type { AppDatabase } from '@loomtiq/db';
import { findGateArrivals } from '../application/arrivals';
import { findVisitLinks, type VisitLinkRow } from '../infra/gate-visit-repository';

vi.mock('../infra/gate-visit-repository', () => ({ findVisitLinks: vi.fn() }));

// The repository is mocked, so the arrivals read never touches the database.
const noDatabase = {} as AppDatabase;

const receiptA = '0199b2a0-7c31-7abc-8def-00000000000a';
const receiptB = '0199b2a0-7c31-7abc-8def-00000000000b';
const receiptC = '0199b2a0-7c31-7abc-8def-00000000000c';
const firstVisit = '0199b2a0-7c31-7abc-8def-000000000101';
const secondVisit = '0199b2a0-7c31-7abc-8def-000000000102';

const earlier = new Date('2026-12-07T04:00:00.000Z');
const later = new Date('2026-12-07T09:00:00.000Z');
const left = new Date('2026-12-07T06:00:00.000Z');

function link(row: Partial<VisitLinkRow> & Pick<VisitLinkRow, 'wantedReceiptId'>): VisitLinkRow {
  return {
    gateVisitId: firstVisit,
    gateInAt: earlier,
    gateOutAt: null,
    visitReceiptId: row.wantedReceiptId,
    letInFromStop: null,
    ...row,
  };
}

describe('gate arrivals', () => {
  beforeEach(() => {
    vi.mocked(findVisitLinks).mockReset();
  });

  it('#116 TC10 gives the visit and every receipt of it, and leaves out a receipt with no visit', async () => {
    vi.mocked(findVisitLinks).mockResolvedValue([
      link({ wantedReceiptId: receiptA, visitReceiptId: receiptA }),
      link({ wantedReceiptId: receiptA, visitReceiptId: receiptB }),
      link({ wantedReceiptId: receiptB, visitReceiptId: receiptA }),
      link({ wantedReceiptId: receiptB, visitReceiptId: receiptB }),
    ]);

    const arrivals = await findGateArrivals(noDatabase, [receiptA, receiptB, receiptC]);

    expect([...arrivals.keys()].sort()).toEqual([receiptA, receiptB]);
    expect(arrivals.get(receiptA)).toEqual({
      gateVisitId: firstVisit,
      gateInAt: earlier,
      gateOutAt: null,
      expectedReceiptIds: [receiptA, receiptB],
      letInFromStop: null,
    });
  });

  it('#116 TC10 gives the newest visit when two visits name one receipt', async () => {
    vi.mocked(findVisitLinks).mockResolvedValue([
      link({ wantedReceiptId: receiptA, gateOutAt: left }),
      link({ wantedReceiptId: receiptA, gateVisitId: secondVisit, gateInAt: later }),
    ]);

    const arrival = (await findGateArrivals(noDatabase, [receiptA])).get(receiptA);

    expect(arrival).toMatchObject({ gateVisitId: secondVisit, gateInAt: later, gateOutAt: null });
  });

  it('#116 TC10 gives the newest visit whatever order the rows come in', async () => {
    vi.mocked(findVisitLinks).mockResolvedValue([
      link({ wantedReceiptId: receiptA, gateVisitId: secondVisit, gateInAt: later }),
      link({ wantedReceiptId: receiptA, gateOutAt: left }),
    ]);

    const arrival = (await findGateArrivals(noDatabase, [receiptA])).get(receiptA);

    expect(arrival?.gateVisitId).toBe(secondVisit);
  });

  it('#116 TC11 reads nothing for no ids, and one query for many', async () => {
    vi.mocked(findVisitLinks).mockResolvedValue([]);

    expect((await findGateArrivals(noDatabase, [])).size).toBe(0);
    expect(findVisitLinks).not.toHaveBeenCalled();

    await findGateArrivals(noDatabase, [receiptA, receiptB, receiptC]);
    expect(findVisitLinks).toHaveBeenCalledTimes(1);
  });
});
