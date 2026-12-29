import { uuidv7 } from '@loomtiq/db';
import { readArrivalPackages } from '../../application/read-arrival-packages';
import { readInboundBoard } from '../../application/read-board';
import type { PurchasingReadCaller } from '../../application/read-support';
import type { expectedReceipt, goodsReceipt } from '../../infra/schema';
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
  insertDeclaredPackage,
  insertExpectedLine,
  insertExpectedReceipt,
  insertGoodsReceipt,
  insertLineProgress,
  insertOrder,
  insertOrderLine,
  insertUnloadingEvent,
} from './purchasing-fixtures';
import { receivePackages } from './parts-fixture';
import { selectsRunBy } from './select-count';

const TODAY = '2026-12-24';
const YESTERDAY = '2026-12-23';
const IN_TWO_DAYS = '2026-12-26';
const IN_SIX_DAYS = '2026-12-30';
const IN_SEVEN_DAYS = '2026-12-31';
const IN_EIGHT_DAYS = '2027-01-01';
const GATE_IN = new Date('2026-12-24T06:00:00Z');
const UNLOADED_AT = new Date('2026-12-24T07:45:00Z');
const NOTHING = { expectedNextSevenDays: 0, atGateOrUnloading: 0, receiptOpen: 0 };

const directory = new Directory();
const supplierId = directory.add('SUP-1');

describe('purchasing arrival packages', () => {
  let gate: FakeGate;

  beforeEach(async () => {
    await database.reset();
    gate = new FakeGate();
  });

  function readerOf(at: Home): PurchasingReadCaller {
    const base = readerFor(at.user, directory, () => Promise.resolve(TODAY));
    return { ...base, activeBranchId: at.branch.id, ports: { ...base.ports, ...gate.ports() } };
  }

  const packagesOf = (at: Home = home()) => readArrivalPackages(readerOf(at));

  /** A submitted expected receipt that declares this many packages. */
  function declared(
    packageCount: number,
    overrides: Partial<typeof expectedReceipt.$inferInsert> = {},
    at: Home = home(),
  ): Promise<string> {
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    return readAs(at.user, async (tx) => {
      const purchaseOrderId = await insertOrder(tx, writer);
      const purchaseOrderLineId = await insertOrderLine(tx, writer, { purchaseOrderId });
      const expectedReceiptId = await insertExpectedReceipt(tx, writer, {
        supplierId,
        expectedArrivalDate: TODAY,
        ...overrides,
      });
      const expectedReceiptLineId = await insertExpectedLine(tx, writer, {
        expectedReceiptId,
        purchaseOrderLineId,
      });
      for (let index = 0; index < packageCount; index += 1) {
        await insertDeclaredPackage(tx, writer, { expectedReceiptId, expectedReceiptLineId });
      }
      return expectedReceiptId;
    });
  }

  /** A goods receipt over the expected receipt, a draft unless `overrides` says otherwise. */
  function receiving(
    expectedReceiptId: string,
    {
      isUnloaded = false,
      ...overrides
    }: Partial<typeof goodsReceipt.$inferInsert> & {
      isUnloaded?: boolean;
    } = {},
  ): Promise<string> {
    const at = home();
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    return readAs(at.user, async (tx) => {
      const goodsReceiptId = await insertGoodsReceipt(tx, writer, {
        expectedReceiptId,
        ...overrides,
      });
      await insertUnloadingEvent(tx, writer, { goodsReceiptId });
      if (isUnloaded) {
        await insertUnloadingEvent(tx, writer, {
          goodsReceiptId,
          action: 'complete',
          at: UNLOADED_AT,
        });
      }
      return goodsReceiptId;
    });
  }

  const confirmedNow = () => ({
    status: 'confirmed' as const,
    number: `GRN-${uuidv7()}`,
    confirmedAt: new Date('2026-12-24T09:00:00Z'),
    confirmedOn: TODAY,
  });

  function gateIn(expectedReceiptId: string, gateOutAt: Date | null = null): void {
    gate.addVisit({
      gateVisitId: uuidv7(),
      gateInAt: GATE_IN,
      gateOutAt,
      expectedReceiptIds: [expectedReceiptId],
    });
  }

  it('#1276 TC1 counts packages due soon, being unloaded and in review in a figure each', async () => {
    await declared(10, { expectedArrivalDate: IN_TWO_DAYS });
    await receiving(await declared(20));
    await receiving(await declared(30), { isUnloaded: true });
    expect(await packagesOf()).toEqual({
      expectedNextSevenDays: 10,
      atGateOrUnloading: 20,
      receiptOpen: 30,
    });
  });

  it('#1276 TC2 counts a gated-in receipt at the gate and not as expected, also overdue or after its vehicle left', async () => {
    gateIn(await declared(1));
    gateIn(await declared(2, { expectedArrivalDate: YESTERDAY }));
    gateIn(await declared(4), new Date('2026-12-24T08:00:00Z'));
    expect(await packagesOf()).toEqual({ ...NOTHING, atGateOrUnloading: 7 });
  });

  it('#1276 TC3 counts no overdue, voided or confirmed receipt, and none due after the seven days', async () => {
    await declared(1, { expectedArrivalDate: YESTERDAY });
    await declared(2, { expectedArrivalDate: IN_SEVEN_DAYS });
    await declared(3, { expectedArrivalDate: IN_EIGHT_DAYS });
    await declared(4, { status: 'voided' });
    await receiving(await declared(5), { isUnloaded: true, ...confirmedNow() });
    expect(await packagesOf()).toEqual(NOTHING);
  });

  it('#1276 TC3 counts a receipt due today and one due six days after', async () => {
    await declared(1);
    await declared(2, { expectedArrivalDate: IN_SIX_DAYS });
    expect(await packagesOf()).toEqual({ ...NOTHING, expectedNextSevenDays: 3 });
  });

  it('#1276 TC3 counts a receipt as expected again when its goods receipt was discarded', async () => {
    await receiving(await declared(3), { isUnloaded: true, status: 'discarded' });
    expect(await packagesOf()).toEqual({ ...NOTHING, expectedNextSevenDays: 3 });
  });

  it('#1276 TC3 counts the packages of two live drafts once, by the newest draft', async () => {
    const expectedReceiptId = await declared(3);
    await receiving(expectedReceiptId, { isUnloaded: true });
    await receiving(expectedReceiptId);
    expect(await packagesOf()).toEqual({ ...NOTHING, atGateOrUnloading: 3 });
  });

  /** A delivery of 10 packages whose confirmed part brought 6; this many of the line are still expected. */
  function partReceived(stillExpectedValue = '4'): Promise<{ id: string; restIds: string[] }> {
    const at = home();
    const writer = { tenant: at.tenant, branchId: at.branch.id };
    return readAs(at.user, async (tx) => {
      const purchaseOrderId = await insertOrder(tx, writer);
      const purchaseOrderLineId = await insertOrderLine(tx, writer, { purchaseOrderId });
      const id = await insertExpectedReceipt(tx, writer, {
        supplierId,
        expectedArrivalDate: TODAY,
      });
      const line = {
        expectedReceiptId: id,
        expectedReceiptLineId: await insertExpectedLine(tx, writer, {
          expectedReceiptId: id,
          purchaseOrderLineId,
        }),
      };
      const packageIds: string[] = [];
      for (let index = 0; index < 10; index += 1) {
        packageIds.push(await insertDeclaredPackage(tx, writer, line));
      }
      const goodsReceiptId = await insertGoodsReceipt(tx, writer, {
        expectedReceiptId: id,
        ...confirmedNow(),
      });
      await receivePackages(tx, writer, { goodsReceiptId, packageIds: packageIds.slice(0, 6) });
      await insertLineProgress(tx, writer, { ...line, stillExpectedValue });
      return { id, restIds: packageIds.slice(6) };
    });
  }

  it('#2105 TC1 counts the rest of a delivery in no figure while nobody receives it', async () => {
    gateIn((await partReceived()).id);

    expect(await packagesOf()).toEqual(NOTHING);
  });

  it('#2105 TC2 counts only the packages still expected while the next part is unloaded, scanned or not', async () => {
    const { id, restIds } = await partReceived();
    const goodsReceiptId = await receiving(id);
    const at = home();
    await readAs(at.user, (tx) =>
      receivePackages(
        tx,
        { tenant: at.tenant, branchId: at.branch.id },
        { goodsReceiptId, packageIds: restIds.slice(0, 1) },
      ),
    );

    expect(await packagesOf()).toEqual({ ...NOTHING, atGateOrUnloading: 4 });
  });

  it('#2105 TC3 counts them as open once the next part is unloaded', async () => {
    await receiving((await partReceived()).id, { isUnloaded: true });

    expect(await packagesOf()).toEqual({ ...NOTHING, receiptOpen: 4 });
  });

  it('#2105 TC4 counts a first part next to a rest as before', async () => {
    await receiving(await declared(20));
    await receiving((await partReceived()).id);

    expect(await packagesOf()).toEqual({ ...NOTHING, atGateOrUnloading: 24 });
  });

  it('#2105 TC5 counts a delivery with nothing still expected in no figure', async () => {
    await receiving((await partReceived('0')).id);

    expect(await packagesOf()).toEqual(NOTHING);
  });

  it('#1276 TC4 gives a board row in review the instant unloading was completed, and any other row null', async () => {
    const inReview = await declared(1);
    await receiving(inReview, { isUnloaded: true });
    const others = [await declared(1), await declared(1), await declared(1)] as const;
    await receiving(others[1]);
    await receiving(others[2], { isUnloaded: true, ...confirmedNow() });
    const { rows } = await readInboundBoard(readerOf(home()), {});
    const startedAt = new Map(rows.map((row) => [row.expectedReceiptId, row.reviewStartedAt]));
    expect(startedAt.get(inReview)).toBe(UNLOADED_AT.toISOString());
    expect(others.map((id) => startedAt.get(id))).toEqual([null, null, null]);
  });

  it('#1276 TC5 gives nothing of another branch or another tenant', async () => {
    await declared(3);
    const tenant = database.fixture.tenants[1];
    const [company] = tenant?.companies ?? [];
    const [branch] = tenant?.branches ?? [];
    if (!tenant || !company || !branch) {
      throw new Error('the fixture needs a second tenant with a branch');
    }
    const elsewhere = { tenant, company, branch, user: tenant.users.corporate };
    for (const other of [otherBranch(), elsewhere]) {
      expect(await packagesOf(other)).toEqual(NOTHING);
    }
  });

  it('#1276 reads many receipts with as many statements as one, and asks the gate once', async () => {
    const reader = readerOf(home());
    const findGateArrivals = vi.fn(reader.ports.findGateArrivals);
    const ports = { ...reader.ports, findGateArrivals };
    const selectsOfRead = () => selectsRunBy((db) => readArrivalPackages({ ...reader, db, ports }));
    await receiving(await declared(1));
    const selectsForOne = await selectsOfRead();
    for (let count = 1; count < 20; count += 1) {
      await receiving(await declared(1));
    }
    findGateArrivals.mockClear();
    expect(await selectsOfRead()).toBe(selectsForOne);
    expect(findGateArrivals).toHaveBeenCalledTimes(1);
  });
});
