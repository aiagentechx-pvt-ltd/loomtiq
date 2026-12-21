import { uuidv7 } from '@loomtiq/db';
import { gateCommandErrors, gateVisitDetailsSchema } from '@loomtiq/contracts';
import { WriteError } from '@loomtiq/write';
import { readGateVisit, readOnSiteVisits } from '../../application/read-gate-visit';
import type { GateReadCaller } from '../../application/read-gate-visit';
import { GateController } from '../../api/gate.controller';
import type { GateRequest } from '../../api/request';
import {
  ALL_KEYS,
  catalogue,
  database,
  ExpectedReceipts,
  home,
  storeGateOut,
  storeVisit,
} from './gate-fixture';
import type { Home } from './gate-fixture';

const receipts = new ExpectedReceipts();
const morning = new Date('2026-12-07T04:00:00.000Z');
const noon = new Date('2026-12-07T08:00:00.000Z');
const evening = new Date('2026-12-07T15:00:00.000Z');

function readerFor(user: Home['user'], lookup = receipts.lookup): GateReadCaller {
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { lookupExpectedReceipts: lookup },
  };
}

function visitAt(gateInAt: Date, expectedReceiptIds: string[], branchId = home().branch.id) {
  return storeVisit(home().user, { branchId, expectedReceiptIds, gateInAt });
}

describe('gate reads', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#117 TC6 lists only visits that have not left, newest gate-in first, in the caller branches', async () => {
    const [a, b, c, d] = [uuidv7(), uuidv7(), uuidv7(), uuidv7()];
    const oldest = await visitAt(morning, [a]);
    const newest = await visitAt(evening, [b]);
    const left = await visitAt(noon, [c]);
    await storeGateOut(home().user, left, evening);
    const elsewhere = await visitAt(noon, [d], home().otherBranch.id);
    const branchUser = home().tenant.users.branch[0];
    if (!branchUser) {
      throw new Error('the fixture needs a user of the first branch');
    }

    const all = await readOnSiteVisits(readerFor(home().user, anyReceipt), {});
    const own = await readOnSiteVisits(readerFor(branchUser, anyReceipt), {});

    expect(all.rows.map((row) => row.id)).toEqual([newest, elsewhere, oldest]);
    expect(own.rows.map((row) => row.id)).toEqual([newest, oldest]);
    expect(all.rows.every((row) => row.gateOutAt === null)).toBe(true);
  });

  it('#117 TC7 names the receipts of each row with one lookup for the page', async () => {
    const [first, second, third] = [1, 2, 3].map(() => receipts.add('submitted'));
    await visitAt(morning, [first, second]);
    await visitAt(evening, [third]);
    const lookup = vi.fn(receipts.lookup);

    const { rows } = await readOnSiteVisits(readerFor(home().user, lookup), {});

    expect(lookup).toHaveBeenCalledTimes(1);
    expect(
      rows.flatMap((row) => row.expectedReceipts.map((receipt) => receipt.number)).sort(),
    ).toEqual(['ER-1', 'ER-2', 'ER-3']);
    expect(rows.map((row) => row.expectedReceipts.length)).toEqual([1, 2]);
  });

  it('#117 TC8 reads one visit by id in the same shape, also after it has left', async () => {
    const id = receipts.add('submitted');
    const visit = await visitAt(morning, [id]);
    const onSite = await readOnSiteVisits(readerFor(home().user), {});

    await storeGateOut(home().user, visit, noon);
    const left = await readGateVisit(readerFor(home().user), visit);

    expect(left).toEqual({
      ...onSite.rows[0],
      gateOutAt: noon.toISOString(),
    });
    // The fake receipt list is shared by the file, so the number depends on the tests before.
    expect(left.expectedReceipts).toEqual([{ id, number: expect.stringMatching(/^ER-\d+$/) }]);
  });

  it('#723 TC1 gives equal details, with both weights and their units, on both reads', async () => {
    const details = gateVisitDetailsSchema.parse({
      driverPhone: '+91 98450 12345',
      containerRef: 'MSKU7712345',
      sealRef: 'SEAL-77',
      invoiceRef: 'INV-2026-114',
      deliveryNoteRef: 'DN-8812',
      grossWeight: { value: '18250.500000', unit: 'kg' },
      invoiceGrossWeight: { value: '18190.000000', unit: 'kg' },
    });
    const visit = await storeVisit(home().user, {
      branchId: home().branch.id,
      expectedReceiptIds: [uuidv7()],
      gateInAt: morning,
      details,
    });

    const list = await readOnSiteVisits(readerFor(home().user, anyReceipt), {});
    const one = await readGateVisit(readerFor(home().user, anyReceipt), visit);

    expect(one.details).toEqual(details);
    expect(list.rows[0]?.details).toEqual(one.details);
  });

  it('#723 TC2 reads a visit stored without details as null details', async () => {
    const visit = await visitAt(morning, [uuidv7()]);

    const list = await readOnSiteVisits(readerFor(home().user, anyReceipt), {});
    const one = await readGateVisit(readerFor(home().user, anyReceipt), visit);

    expect(one.details).toEqual(gateVisitDetailsSchema.parse({}));
    expect(list.rows[0]?.details).toEqual(one.details);
  });

  it('#117 TC10 shows another tenant no visit, on the list or by id', async () => {
    const visit = await visitAt(morning, [receipts.add('submitted')]);
    const other = database.fixture.tenants[1]?.users.corporate;
    if (!other) {
      throw new Error('the fixture needs a second tenant');
    }

    const list = await readOnSiteVisits(readerFor(other, anyReceipt), {});
    const outcome = await readGateVisit(readerFor(other, anyReceipt), visit).catch(
      (error: unknown) => error,
    );

    expect(list.rows).toEqual([]);
    expect(outcome).toBeInstanceOf(WriteError);
    expect((outcome as WriteError).toBody().code).toBe(gateCommandErrors.gateVisitNotFound.code);
  });

  it('#117 TC9 serves both reads through the controller to a caller with the view key', async () => {
    const visit = await visitAt(morning, [receipts.add('submitted')]);
    const { user } = home();
    const request: GateRequest = {
      accessPrincipal: {
        loginId: user.email,
        permissions: new Set(ALL_KEYS),
        auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
        activeBranchId: null,
      },
    };
    const controller = new GateController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: { lookupExpectedReceipts: receipts.lookup },
    });

    const list = await controller.onSite(request, {});
    const one = await controller.visit(request, visit);

    expect(list.data.rows.map((row) => row.id)).toEqual([visit]);
    expect(one.data.id).toBe(visit);
  });
});

/** A port that knows any receipt, for the tests that do not look at the numbers. */
function anyReceipt(_tx: unknown, ids: readonly string[]) {
  return Promise.resolve(
    new Map(
      ids.map((id) => [
        id,
        { id, number: 'ER-X', status: 'submitted', branchId: home().branch.id },
      ]),
    ),
  );
}
