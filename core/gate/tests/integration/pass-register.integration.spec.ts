import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import type { GatePassPage, OutboundGatePassRecord } from '../../application/ports';
import { readPassRegister } from '../../application/read-pass-register';
import type { GateReadCaller } from '../../application/read-gate-visit';
import { database, home, storeGateOut, storeVisit } from './gate-fixture';

const NOON = Date.parse('2026-12-29T12:00:00.000Z');
const MILLIS_PER_MINUTE = 60_000;
const minutesAfterNoon = (minutes: number) => new Date(NOON + minutes * MILLIS_PER_MINUTE);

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

/** The passes another module would own, paged as its query would page them. */
class PassSource {
  private readonly passes: OutboundGatePassRecord[] = [];

  add(minutes: number, pass: Partial<OutboundGatePassRecord> = {}): OutboundGatePassRecord {
    const added = {
      gatePassId: uuidv7(),
      number: `GP-${minutes}`,
      vehicleRef: 'TRK-4471',
      driverName: 'Rahul',
      sealRef: null,
      partyName: 'Meridian Fabrics',
      document: { id: uuidv7(), number: `DOC-${minutes}` },
      paperRef: null,
      issuedAt: minutesAfterNoon(minutes),
      isCancelled: false,
      leftAt: null,
      ...pass,
    };
    this.passes.push(added);
    return added;
  }

  list = async (tx: AppDatabase, page: GatePassPage): Promise<OutboundGatePassRecord[]> => {
    await tx.execute('select 1');
    const { after } = page;
    return this.passes
      .filter(
        ({ issuedAt, gatePassId }) =>
          after === undefined ||
          issuedAt < after.issuedAt ||
          (issuedAt.getTime() === after.issuedAt.getTime() && gatePassId < after.gatePassId),
      )
      .sort(
        (a, b) =>
          b.issuedAt.getTime() - a.issuedAt.getTime() || (a.gatePassId > b.gatePassId ? -1 : 1),
      )
      .slice(0, page.limit);
  };
}

function register(
  sources: Pick<GateReadCaller['ports'], 'inboundGatePasses' | 'outboundGatePasses'>,
  query: Record<string, unknown> = {},
  db: AppDatabase = database.app,
) {
  const { user, branch } = home();
  const caller: GateReadCaller = {
    db,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { lookupExpectedReceipts: () => Promise.resolve(new Map()), ...sources },
  };
  return readPassRegister(caller, branch.id, query);
}

const storeGateIn = (expectedReceiptId: string, minutes: number) =>
  storeVisit(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds: [expectedReceiptId],
    gateInAt: minutesAfterNoon(minutes),
  });

describe('the register of all gate passes', () => {
  it('#1810 TC1 pages over both kinds', async () => {
    const inbound = new PassSource();
    const outbound = new PassSource();
    const issued: string[] = [];
    for (let turn = 0; turn < 30; turn += 1) {
      issued.push(inbound.add(turn).gatePassId, outbound.add(turn).gatePassId);
    }
    const sources = { inboundGatePasses: inbound.list, outboundGatePasses: outbound.list };

    const read: string[] = [];
    let pageToken: string | null | undefined;
    for (const isLast of [false, false, true]) {
      const page = await register(sources, { pageSize: 20, pageToken: pageToken ?? undefined });
      expect(page.rows).toHaveLength(20);
      expect(page.nextPageToken === null).toBe(isLast);
      read.push(...page.rows.map((row) => row.gatePassId));
      pageToken = page.nextPageToken;
    }

    expect(read).toEqual([...issued].reverse());
  });

  it('#1810 TC2 works out where the vehicle is', async () => {
    const inbound = new PassSource();
    const outbound = new PassSource();
    const onSite = inbound.add(1);
    const left = inbound.add(2);
    inbound.add(3);
    inbound.add(4, { isCancelled: true });
    outbound.add(5);
    outbound.add(6, { leftAt: minutesAfterNoon(60) });
    outbound.add(7, { isCancelled: true });
    await storeGateIn(onSite.document.id, 10);
    await storeGateOut(home().user, await storeGateIn(left.document.id, 20), minutesAfterNoon(30));
    const sources = { inboundGatePasses: inbound.list, outboundGatePasses: outbound.list };

    const { rows } = await register(sources);

    const at = (minutes: number) => minutesAfterNoon(minutes).toISOString();
    expect(rows.map((row) => [row.number, row.state, row.gateInAt, row.gateOutAt])).toEqual([
      ['GP-7', 'cancelled', null, null],
      ['GP-6', 'left', null, at(60)],
      ['GP-5', 'issued', null, null],
      ['GP-4', 'cancelled', null, null],
      ['GP-3', 'issued', null, null],
      ['GP-2', 'left', at(20), at(30)],
      ['GP-1', 'on_site', at(10), null],
    ]);
  });

  it('#1810 TC2 keeps a vehicle on site when its pass was cancelled after the gate-in', async () => {
    const inbound = new PassSource();
    const pass = inbound.add(1, { isCancelled: true });
    await storeGateIn(pass.document.id, 10);

    const { rows } = await register({ inboundGatePasses: inbound.list });

    expect(rows).toMatchObject([{ state: 'on_site' }]);
  });

  it('#1810 TC2 filters by direction and by state', async () => {
    const inbound = new PassSource();
    const outbound = new PassSource();
    const onSite = inbound.add(1);
    inbound.add(2);
    outbound.add(3);
    await storeGateIn(onSite.document.id, 10);
    const sources = { inboundGatePasses: inbound.list, outboundGatePasses: outbound.list };
    const numbers = async (query: Record<string, unknown>) =>
      (await register(sources, query)).rows.map((row) => row.number);

    expect(await numbers({ direction: 'outbound' })).toEqual(['GP-3']);
    expect(await numbers({ direction: 'inbound' })).toEqual(['GP-2', 'GP-1']);
    expect(await numbers({ state: 'on_site' })).toEqual(['GP-1']);
  });

  it('#1810 TC2 names the next page although no pass of this one has the state', async () => {
    const inbound = new PassSource();
    const onSite = inbound.add(1);
    inbound.add(2);
    await storeGateIn(onSite.document.id, 10);

    const short = await register(
      { inboundGatePasses: inbound.list },
      { state: 'on_site', pageSize: 1 },
    );

    expect(short.rows).toEqual([]);
    expect(short.nextPageToken).not.toBeNull();
  });

  it('#1810 TC1 asks both sources for the active branch and the search', async () => {
    const inbound = new PassSource();
    const outbound = new PassSource();
    const sources = {
      inboundGatePasses: vi.fn(inbound.list),
      outboundGatePasses: vi.fn(outbound.list),
    };

    await register(sources, { search: 'TRK-44', pageSize: 5 });

    const asked = { branchId: home().branch.id, search: 'TRK-44', limit: 6 };
    expect(sources.inboundGatePasses).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining(asked),
    );
    expect(sources.outboundGatePasses).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining(asked),
    );
  });

  it('#1810 TC3 works without shipping', async () => {
    const inbound = new PassSource();
    const pass = inbound.add(1);

    const { rows } = await register({ inboundGatePasses: inbound.list });

    expect(rows).toMatchObject([{ gatePassId: pass.gatePassId, direction: 'inbound' }]);
    expect(await register({})).toEqual({ rows: [], nextPageToken: null });
  });

  it('#1810 TC4 reads a fixed number of statements', async () => {
    const inbound = new PassSource();
    const outbound = new PassSource();
    for (let turn = 0; turn < 25; turn += 1) {
      await storeGateIn(inbound.add(turn).document.id, turn);
      outbound.add(turn);
    }
    const sources = { inboundGatePasses: inbound.list, outboundGatePasses: outbound.list };
    const statementsOf = async (pageSize: number) => {
      counting.reset();
      const { rows } = await register(sources, { pageSize }, counting.db);
      expect(rows).toHaveLength(pageSize);
      return counting.statements();
    };

    expect(await statementsOf(50)).toBe(await statementsOf(5));
  });
});
