import { gateVisitDetailsSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { WriteErrorCode } from '@loomtiq/write';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { readOnSiteVisits, type GateReadCaller } from '../../application/read-gate-visit';
import { encodeOnSiteCursor } from '../../domain/page-cursor';
import { database, ExpectedReceipts, home, storeGateOut, storeVisit } from './gate-fixture';

const receipts = new ExpectedReceipts();
const firstGateIn = new Date('2026-12-07T04:00:00.000Z');
const MILLIS_PER_SECOND = 1000;
const DISTINCT_INSTANTS = 40;

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
});

function readerWith(
  lookup: GateReadCaller['ports']['lookupExpectedReceipts'],
  db = database.app,
): GateReadCaller {
  const { user } = home();
  return {
    db,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { lookupExpectedReceipts: lookup },
  };
}

/** The visit is stored with one expected receipt the fake port knows. */
function storeVisitAt(gateInAt: Date): Promise<string> {
  return storeVisit(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds: [receipts.add('submitted')],
    gateInAt,
  });
}

async function storeVisits(count: number, instants: number): Promise<{ id: string; at: Date }[]> {
  const stored: { id: string; at: Date }[] = [];
  for (let index = 0; index < count; index += 1) {
    const at = new Date(firstGateIn.getTime() + (index % instants) * MILLIS_PER_SECOND);
    stored.push({ id: await storeVisitAt(at), at });
  }
  return stored;
}

describe('on-site visits in pages', () => {
  it('PICK-08 TC1 on-site visits come in pages, newest first', async () => {
    const stored = await storeVisits(130, DISTINCT_INSTANTS);
    const newestFirst = [...stored]
      .sort((a, b) => b.at.getTime() - a.at.getTime() || b.id.localeCompare(a.id))
      .map((visit) => visit.id);

    const pages: string[][] = [];
    const tokens: (string | null)[] = [];
    let pageToken: string | undefined;
    do {
      const page = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {
        pageSize: 50,
        pageToken,
      });
      pages.push(page.rows.map((row) => row.id));
      tokens.push(page.nextPageToken);
      pageToken = page.nextPageToken ?? undefined;
    } while (pageToken !== undefined);

    expect(pages.map((ids) => ids.length)).toEqual([50, 50, 30]);
    expect(tokens.map((token) => token === null)).toEqual([false, false, true]);
    expect(pages.flat()).toEqual(newestFirst);
    expect(new Set(pages.flat()).size).toBe(130);
  });

  it('PICK-08 TC2 a visit that has left is not listed on any page', async () => {
    const [first, left, last] = await storeVisits(3, 3);
    if (!first || !left || !last) {
      throw new Error('three visits were stored');
    }
    await storeGateOut(home().user, left.id, new Date('2026-12-07T20:00:00.000Z'));

    const firstPage = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {
      pageSize: 1,
    });
    const secondPage = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {
      pageSize: 1,
      pageToken: firstPage.nextPageToken ?? undefined,
    });

    expect([...firstPage.rows, ...secondPage.rows].map((row) => row.id)).toEqual([
      last.id,
      first.id,
    ]);
    expect(secondPage.nextPageToken).toBeNull();
  });

  it('PICK-08 TC3 a page of 5 and a page of 50 take the same statements and one port call', async () => {
    await storeVisits(60, DISTINCT_INSTANTS);
    const lookup = vi.fn(receipts.lookup);
    const countedRead = async (pageSize: number) => {
      lookup.mockClear();
      counting.reset();
      const page = await readOnSiteVisits(readerWith(lookup, counting.db), home().branch.id, {
        pageSize,
      });
      return {
        rows: page.rows.length,
        statements: counting.statements(),
        calls: lookup.mock.calls.length,
      };
    };

    const small = await countedRead(5);
    const large = await countedRead(50);

    expect([small.rows, large.rows]).toEqual([5, 50]);
    // Equal counts prove the page size does not change it; the exact count is pinned below.
    expect(large.statements).toBe(small.statements);
    // Measured 19 Dec 2026: the scope read, the visits page and the links read for its visits.
    // #724 adds one read for the page's checks and one for its photos; #2021 adds one for its doors.
    // #745 adds the count: the last statement is the total's (the integration run measures it).
    expect(small.statements).toBe(9);
    expect([small.calls, large.calls]).toEqual([1, 1]);
  });

  it('#745 TC1 a page of 2 with 3 on site gives 2 rows and a total of 3', async () => {
    await storeVisits(3, 3);

    const page = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {
      pageSize: 2,
    });

    expect(page.rows).toHaveLength(2);
    expect(page.total).toBe(3);
  });

  it('#745 TC2 a visit that has left is not counted', async () => {
    const [, left] = await storeVisits(3, 3);
    if (!left) {
      throw new Error('three visits were stored');
    }
    await storeGateOut(home().user, left.id, new Date('2026-12-07T20:00:00.000Z'));

    const page = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {
      pageSize: 2,
    });

    expect(page.total).toBe(2);
  });

  it('#745 TC3 each tenant counts only its own visits', async () => {
    await storeVisits(2, 2);
    const otherTenant = database.fixture.tenants[1];
    const other = otherTenant?.users.corporate;
    const otherBranch = otherTenant?.branches[0];
    if (!other || !otherBranch) {
      throw new Error('the fixture needs a second tenant with a branch');
    }
    await storeVisit(other, {
      branchId: otherBranch.id,
      expectedReceiptIds: [receipts.add('submitted', otherBranch.id)],
      gateInAt: firstGateIn,
    });
    const otherReader: GateReadCaller = {
      db: database.app,
      auth: { tenantId: other.tenantId, userId: other.id, assignment: other.assignment },
      resolver: database.resolver,
      ports: { lookupExpectedReceipts: receipts.lookup },
    };

    const seenByOther = await readOnSiteVisits(otherReader, otherBranch.id, {});
    const seenAtHome = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {});

    expect(seenByOther.total).toBe(1);
    expect(seenAtHome.total).toBe(2);
  });

  it('#723 TC1b a page row carries the details of its visit', async () => {
    const details = gateVisitDetailsSchema.parse({ sealRef: 'SEAL-77' });
    const id = await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [receipts.add('submitted')],
      gateInAt: firstGateIn,
      details,
    });

    const page = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {
      pageSize: 5,
    });

    expect(page.rows.find((row) => row.id === id)?.details).toEqual(details);
  });

  it('PICK-08 TC4 a bad page token is refused naming pageToken', async () => {
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const goodInstant = firstGateIn.toISOString();
    const tokens = [
      'not-a-token',
      encode({}),
      encode({ gateInAt: goodInstant, gateVisitId: 'not-an-id' }),
      encode({ gateInAt: 'yesterday', gateVisitId: uuidv7() }),
      encode({ gateInAt: '0000-01-01T00:00:00.000Z', gateVisitId: uuidv7() }),
      encode({ gateInAt: `${goodInstant}\u0000`, gateVisitId: uuidv7() }),
      encode({ gateInAt: goodInstant, gateVisitId: `${uuidv7()}\u0000` }),
    ];

    for (const pageToken of tokens) {
      await expect(
        readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, { pageToken }),
      ).rejects.toMatchObject({
        code: WriteErrorCode.invalid,
        fields: [expect.objectContaining({ field: 'pageToken' })],
      });
    }
  });

  it('PICK-08 TC4 a token made by the server is accepted and a page size above the limit is refused', async () => {
    const token = encodeOnSiteCursor({
      gateInAt: firstGateIn.toISOString(),
      gateVisitId: uuidv7(),
    });

    const page = await readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, {
      pageToken: token,
    });

    expect(page).toEqual({ rows: [], nextPageToken: null, total: 0 });
    await expect(
      readOnSiteVisits(readerWith(receipts.lookup), home().branch.id, { pageSize: 501 }),
    ).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
      fields: [expect.objectContaining({ field: 'pageSize' })],
    });
  });
});
