import type { ReportPeriod } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { readReceivingMeasures } from '../../application/read-receiving-measures';
import type { PurchasingReadCaller } from '../../application/read-support';
import type { ReceiptReleases } from '../../domain/dock-to-stock';
import type { goodsReceipt } from '../../infra/schema';
import {
  database,
  Directory,
  home,
  otherBranch,
  readAs,
  readerFor,
  type Home,
} from './command-fixture';
import { FakeGate } from './fake-gate';
import {
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertUnloadingEvent,
} from './purchasing-fixtures';
import { selectsRunBy } from './select-count';

/** A Thursday. */
const TODAY = '2026-12-24';
const WEEKS_WITHOUT_RECEIPTS = 11;

const directory = new Directory();

/** Stands in for quality: what it decided on each receipt, by goods receipt id. */
class FakeReleases {
  private readonly byReceipt = new Map<string, ReceiptReleases>();
  readonly askedBranchIds: string[] = [];

  add(goodsReceiptId: string, releases: ReceiptReleases): void {
    this.byReceipt.set(goodsReceiptId, releases);
  }

  find: NonNullable<PurchasingReadCaller['ports']['findReceiptReleases']> = (_tx, asked) => {
    this.askedBranchIds.push(asked.branchId);
    return Promise.resolve(
      new Map(
        asked.goodsReceiptIds.flatMap((id) => {
          const releases = this.byReceipt.get(id);
          return releases ? [[id, releases] as const] : [];
        }),
      ),
    );
  };
}

describe('purchasing receiving measures', () => {
  let gate: FakeGate;
  let releases: FakeReleases;

  beforeEach(async () => {
    await database.reset();
    gate = new FakeGate();
    releases = new FakeReleases();
  });

  function readerOf(at: Home): PurchasingReadCaller {
    const base = readerFor(at.user, directory, () => Promise.resolve(TODAY));
    return {
      ...base,
      activeBranchId: at.branch.id,
      ports: { ...base.ports, ...gate.ports(), findReceiptReleases: releases.find },
    };
  }

  function readerWithVisits(at: Home): PurchasingReadCaller {
    const reader = readerOf(at);
    return { ...reader, ports: { ...reader.ports, ...gate.visitsPorts() } };
  }

  const measuresOf = (at: Home = home(), period: ReportPeriod = 'last_30_days') =>
    readReceivingMeasures(readerOf(at), { period });

  /** A confirmed receipt that posted stock, with a vehicle gated in at 08:00 unless `gateIn` says otherwise. */
  async function confirmedReceipt(
    input: {
      day?: string;
      confirmedAt?: string;
      gateIn?: string | null;
      overrides?: Partial<typeof goodsReceipt.$inferInsert>;
    } = {},
  ): Promise<string> {
    const { day = TODAY, confirmedAt = '10:00', gateIn = '08:00' } = input;
    const at = home();
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    const ids = await readAs(at.user, async (tx) => {
      const expectedReceiptId = await insertExpectedReceipt(tx, writer);
      const goodsReceiptId = await insertGoodsReceipt(tx, writer, {
        expectedReceiptId,
        status: 'confirmed',
        number: `GRN-${uuidv7()}`,
        businessDate: day,
        confirmedOn: day,
        confirmedAt: new Date(`${day}T${confirmedAt}:00Z`),
        movementId: uuidv7(),
        ...input.overrides,
      });
      return { expectedReceiptId, goodsReceiptId };
    });
    if (gateIn !== null) {
      gate.addVisit({
        gateVisitId: uuidv7(),
        gateInAt: new Date(`${day}T${gateIn}:00Z`),
        gateOutAt: null,
        expectedReceiptIds: [ids.expectedReceiptId],
      });
    }
    return ids.goodsReceiptId;
  }

  const todayAt = (time: string) => new Date(`${TODAY}T${time}:00Z`);

  it('#1275 TC2 counts a receipt without inspection from gate-in to its confirmation', async () => {
    await confirmedReceipt();
    const { dockToStock, weeks } = await measuresOf();
    expect(dockToStock.current).toEqual({ medianMinutes: 120, receiptCount: 1, waitingCount: 0 });
    expect(weeks.at(-1)).toEqual({
      weekStartsOn: '2026-12-21',
      medianMinutes: 120,
      receiptCount: 1,
    });
  });

  it('#1275 TC3 counts an inspected receipt to its last release, and only as waiting while a lot is open', async () => {
    const released = await confirmedReceipt();
    releases.add(released, { openRequests: 0, lastReleasedAt: todayAt('15:00') });
    const open = await confirmedReceipt();
    releases.add(open, { openRequests: 1, lastReleasedAt: todayAt('11:00') });
    const { dockToStock } = await measuresOf();
    expect(dockToStock.current).toEqual({ medianMinutes: 420, receiptCount: 1, waitingCount: 1 });
    expect(releases.askedBranchIds).toEqual([home().branch.id]);
  });

  it('#1275 TC4 leaves out receipts without a gate-in, without posted stock or rejected whole', async () => {
    await confirmedReceipt({ gateIn: null });
    await confirmedReceipt({ overrides: { movementId: null } });
    await confirmedReceipt({ overrides: { expectedReceiptId: null } });
    const rejected = await confirmedReceipt();
    releases.add(rejected, { openRequests: 0, lastReleasedAt: null });
    const { dockToStock, confirmedSameDay } = await measuresOf();
    expect(dockToStock.current).toEqual({ medianMinutes: null, receiptCount: 0, waitingCount: 0 });
    expect(confirmedSameDay.current).toEqual({ sameDay: 4, confirmed: 4 });
  });

  it('#1275 TC4 gives no dock-to-stock time when the host does not say what was released', async () => {
    await confirmedReceipt();
    const { findReceiptReleases: _none, ...ports } = readerOf(home()).ports;
    const measures = await readReceivingMeasures(
      { ...readerOf(home()), ports },
      { period: 'last_30_days' },
    );
    expect(measures.dockToStock.current).toEqual({
      medianMinutes: null,
      receiptCount: 0,
      waitingCount: 0,
    });
    expect(measures.confirmedSameDay.current).toEqual({ sameDay: 1, confirmed: 1 });
  });

  it('#1275 TC5 counts the receipts confirmed on their own business date', async () => {
    await confirmedReceipt();
    await confirmedReceipt();
    await confirmedReceipt({ overrides: { businessDate: '2026-12-23' } });
    const { confirmedSameDay } = await measuresOf();
    expect(confirmedSameDay).toEqual({
      current: { sameDay: 2, confirmed: 3 },
      previous: { sameDay: 0, confirmed: 0 },
    });
  });

  it('#1275 TC5 puts a receipt in the period of the date it was confirmed on', async () => {
    await confirmedReceipt({ day: '2026-12-21' });
    await confirmedReceipt({ day: '2026-12-17', confirmedAt: '09:00' });
    await confirmedReceipt({ day: '2026-12-18' });
    await confirmedReceipt({ overrides: { confirmedOn: null } });
    const { dockToStock } = await measuresOf(home(), 'this_week');
    expect(dockToStock).toEqual({
      current: { medianMinutes: 120, receiptCount: 1, waitingCount: 0 },
      previous: { medianMinutes: 60, receiptCount: 1, waitingCount: 0 },
    });
  });

  it('#1275 TC5 compares a quarter with a day before the twelve weeks of the trend', async () => {
    await confirmedReceipt({ day: '2026-07-01' });
    const { confirmedSameDay, weeks } = await measuresOf(home(), 'quarter_to_date');
    expect(confirmedSameDay.previous).toEqual({ sameDay: 1, confirmed: 1 });
    expect(weeks.every(({ receiptCount }) => receiptCount === 0)).toBe(true);
  });

  it('#1275 TC6 keeps a week without receipts in the trend, with no median', async () => {
    await confirmedReceipt({ day: '2026-10-11' });
    const { weeks } = await measuresOf(home(), 'this_week');
    expect(weeks[0]).toEqual({ weekStartsOn: '2026-10-05', medianMinutes: 120, receiptCount: 1 });
    const empty = weeks.filter(({ receiptCount }) => receiptCount === 0);
    expect(empty).toHaveLength(WEEKS_WITHOUT_RECEIPTS);
    expect(empty.every(({ medianMinutes }) => medianMinutes === null)).toBe(true);
  });

  it('#1275 TC7 reads 50 receipts with as many statements as one, and asks gate and quality once', async () => {
    const reader = readerOf(home());
    const findGateArrivals = vi.fn(reader.ports.findGateArrivals);
    const findReceiptReleases = vi.fn(releases.find);
    const ports = { ...reader.ports, findGateArrivals, findReceiptReleases };
    const selectsOfRead = () =>
      selectsRunBy((db) =>
        readReceivingMeasures({ ...reader, db, ports }, { period: 'last_30_days' }),
      );
    await confirmedReceipt();
    const selectsForOne = await selectsOfRead();
    for (let count = 1; count < 50; count += 1) {
      await confirmedReceipt();
    }
    expect((await measuresOf()).dockToStock.current.receiptCount).toBe(50);
    findGateArrivals.mockClear();
    findReceiptReleases.mockClear();
    expect(await selectsOfRead()).toBe(selectsForOne);
    expect(findGateArrivals).toHaveBeenCalledTimes(1);
    expect(findReceiptReleases).toHaveBeenCalledTimes(1);
  });

  it('#1275 TC8 gives nothing of another branch or another tenant', async () => {
    await confirmedReceipt();
    const tenant = database.fixture.tenants[1];
    const [company] = tenant?.companies ?? [];
    const [branch] = tenant?.branches ?? [];
    if (!tenant || !company || !branch) {
      throw new Error('the fixture needs a second tenant with a branch');
    }
    const elsewhere = { tenant, company, branch, user: tenant.users.corporate };
    for (const other of [otherBranch(), elsewhere]) {
      const { dockToStock, confirmedSameDay } = await measuresOf(other);
      expect(dockToStock.current.receiptCount).toBe(0);
      expect(confirmedSameDay.current.confirmed).toBe(0);
    }
  });

  it('#1275 TC8 refuses a read without an active branch', async () => {
    const noBranch = { ...readerOf(home()), activeBranchId: null };
    await expect(readReceivingMeasures(noBranch, { period: 'this_week' })).rejects.toMatchObject({
      code: 'AUTH-006',
    });
  });

  it('#1275 TC8 refuses a period it does not know', async () => {
    await expect(
      readReceivingMeasures(readerOf(home()), { period: 'last_year' }),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'period' }] });
  });

  it('#2108 TC6 measures each part of one expected receipt from its own visit', async () => {
    const at = home();
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    const expectedReceiptId = await readAs(at.user, (tx) => insertExpectedReceipt(tx, writer));
    const firstId = await readAs(at.user, (tx) =>
      insertGoodsReceipt(tx, writer, {
        expectedReceiptId,
        status: 'confirmed',
        number: `GRN-${uuidv7()}`,
        businessDate: TODAY,
        confirmedOn: TODAY,
        confirmedAt: todayAt('10:00'),
        movementId: uuidv7(),
      }),
    );
    const secondId = await readAs(at.user, (tx) =>
      insertGoodsReceipt(tx, writer, {
        expectedReceiptId,
        status: 'confirmed',
        number: `GRN-${uuidv7()}`,
        businessDate: TODAY,
        confirmedOn: TODAY,
        confirmedAt: todayAt('15:00'),
        movementId: uuidv7(),
      }),
    );
    await readAs(at.user, async (tx) => {
      await insertUnloadingEvent(tx, writer, { goodsReceiptId: firstId, at: todayAt('08:30') });
      await insertUnloadingEvent(tx, writer, { goodsReceiptId: secondId, at: todayAt('14:30') });
    });
    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: todayAt('08:00'),
      gateOutAt: todayAt('11:00'),
      expectedReceiptIds: [expectedReceiptId],
    });
    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: todayAt('14:00'),
      gateOutAt: null,
      expectedReceiptIds: [expectedReceiptId],
    });
    const { dockToStock } = await readReceivingMeasures(readerWithVisits(at), {
      period: 'last_30_days',
    });
    expect(dockToStock.current).toEqual({ medianMinutes: 90, receiptCount: 2, waitingCount: 0 });
  });

  it('#2108 TC7 keeps the newest visit when the visits port is not wired', async () => {
    const at = home();
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    const expectedReceiptId = await readAs(at.user, (tx) => insertExpectedReceipt(tx, writer));
    await readAs(at.user, (tx) =>
      insertGoodsReceipt(tx, writer, {
        expectedReceiptId,
        status: 'confirmed',
        number: `GRN-${uuidv7()}`,
        businessDate: TODAY,
        confirmedOn: TODAY,
        confirmedAt: todayAt('10:00'),
        movementId: uuidv7(),
      }),
    );
    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: todayAt('08:00'),
      gateOutAt: todayAt('11:00'),
      expectedReceiptIds: [expectedReceiptId],
    });
    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: todayAt('14:00'),
      gateOutAt: null,
      expectedReceiptIds: [expectedReceiptId],
    });
    const { dockToStock } = await measuresOf();
    expect(dockToStock.current).toEqual({ medianMinutes: null, receiptCount: 0, waitingCount: 0 });
  });

  it('#2108 TC8 leaves out a receipt whose unloading started before every gate-in', async () => {
    const at = home();
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    const expectedReceiptId = await readAs(at.user, (tx) => insertExpectedReceipt(tx, writer));
    const goodsReceiptId = await readAs(at.user, (tx) =>
      insertGoodsReceipt(tx, writer, {
        expectedReceiptId,
        status: 'confirmed',
        number: `GRN-${uuidv7()}`,
        businessDate: TODAY,
        confirmedOn: TODAY,
        confirmedAt: todayAt('10:00'),
        movementId: uuidv7(),
      }),
    );
    await readAs(at.user, (tx) =>
      insertUnloadingEvent(tx, writer, { goodsReceiptId, at: todayAt('07:00') }),
    );
    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: todayAt('08:00'),
      gateOutAt: null,
      expectedReceiptIds: [expectedReceiptId],
    });
    const { dockToStock } = await readReceivingMeasures(readerWithVisits(at), {
      period: 'last_30_days',
    });
    expect(dockToStock.current).toEqual({ medianMinutes: null, receiptCount: 0, waitingCount: 0 });
  });
});
