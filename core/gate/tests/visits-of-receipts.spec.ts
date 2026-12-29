import type { AppDatabase } from '@loomtiq/db';
import { findGateVisitsOfReceipts } from '../application/visits-of-receipts';
import { findVisitLinks, type VisitLinkRow } from '../infra/gate-visit-repository';

vi.mock('../infra/gate-visit-repository', () => ({ findVisitLinks: vi.fn() }));

// The repository is mocked, so the read never touches the database.
const noDatabase = {} as AppDatabase;

const receiptA = '0199b2a0-7c31-7abc-8def-00000000000a';
const receiptB = '0199b2a0-7c31-7abc-8def-00000000000b';
const firstVisit = '0199b2a0-7c31-7abc-8def-000000000101';
const secondVisit = '0199b2a0-7c31-7abc-8def-000000000102';

const earlier = new Date('2026-12-07T04:00:00.000Z');
const later = new Date('2026-12-07T09:00:00.000Z');

function link(row: Partial<VisitLinkRow>): VisitLinkRow {
  return {
    wantedReceiptId: receiptA,
    gateVisitId: firstVisit,
    gateInAt: earlier,
    gateOutAt: null,
    visitReceiptId: receiptA,
    letInFromStop: null,
    ...row,
  };
}

describe('every gate visit of an expected receipt', () => {
  beforeEach(() => {
    vi.mocked(findVisitLinks).mockReset();
  });

  it('#2007 TC1 lists the oldest visit first whatever order the rows come in', async () => {
    vi.mocked(findVisitLinks).mockResolvedValue([
      link({ gateVisitId: secondVisit, gateInAt: later }),
      link({}),
    ]);

    const visits = (await findGateVisitsOfReceipts(noDatabase, [receiptA])).get(receiptA);

    expect(visits?.map((visit) => visit.gateVisitId)).toEqual([firstVisit, secondVisit]);
  });

  it('#2007 TC3 lists the smaller visit id first when two gate-ins share an instant', async () => {
    vi.mocked(findVisitLinks).mockResolvedValue([link({ gateVisitId: secondVisit }), link({})]);

    const visits = (await findGateVisitsOfReceipts(noDatabase, [receiptA])).get(receiptA);

    expect(visits?.map((visit) => visit.gateVisitId)).toEqual([firstVisit, secondVisit]);
  });

  it('#2007 TC2 lists a visit once for each asked receipt, with every receipt it brings', async () => {
    vi.mocked(findVisitLinks).mockResolvedValue([
      link({ visitReceiptId: receiptB }),
      link({}),
      link({ wantedReceiptId: receiptB }),
      link({ wantedReceiptId: receiptB, visitReceiptId: receiptB }),
    ]);

    const visits = await findGateVisitsOfReceipts(noDatabase, [receiptA, receiptB]);

    for (const receiptId of [receiptA, receiptB]) {
      expect(visits.get(receiptId)).toHaveLength(1);
      expect([...(visits.get(receiptId)?.[0]?.expectedReceiptIds ?? [])].sort()).toEqual([
        receiptA,
        receiptB,
      ]);
    }
  });

  it('#2007 TC6 reads nothing when no receipt is asked', async () => {
    expect((await findGateVisitsOfReceipts(noDatabase, [])).size).toBe(0);
    expect(findVisitLinks).not.toHaveBeenCalled();
  });
});
