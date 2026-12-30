import { and, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { auditEntryProbe } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { readOnSiteVisits } from '../../application/read-gate-visit';
import { recordGateInCommand, recordGateOutCommand } from '../../index';
import { gateVisitExpectedReceipt } from '../../infra/schema';
import {
  callerWith,
  database,
  ExpectedReceipts,
  home,
  optionsFor,
  readAs,
  storeVisit,
  VEHICLE_REF,
} from './gate-fixture';

const receipts = new ExpectedReceipts();
const EARLIER = new Date('2026-12-07T04:30:00.000Z');

function gateInBody(expectedReceiptIds: string[]) {
  return {
    commandId: uuidv7(),
    businessDate: '2026-12-07',
    vehicleRef: VEHICLE_REF,
    driverName: 'Ravi',
    expectedReceiptIds,
  };
}

async function recordGateIn(body = gateInBody([receipts.add('submitted')])) {
  const recorded = await executeCommand(
    await callerWith(home().user),
    recordGateInCommand(optionsFor(receipts)),
    body,
  );
  return recorded.data;
}

/** A visit that came in earlier, at this branch and with the usual vehicle unless given. */
function visitOnSite(
  expectedReceiptIds: string[],
  overrides: { vehicleRef?: string; branchId?: string } = {},
) {
  return storeVisit(home().user, {
    branchId: home().branch.id,
    expectedReceiptIds,
    gateInAt: EARLIER,
    ...overrides,
  });
}

/** The visit's links to its expected receipts, as stored. */
function linksOf(gateVisitId: string) {
  return readAs(home().user, (tx) =>
    tx
      .select()
      .from(gateVisitExpectedReceipt)
      .where(eq(gateVisitExpectedReceipt.gateVisitId, gateVisitId)),
  );
}

/** Every gate-out the audit holds for the visit, so a second one shows. */
async function auditedGateOuts(gateVisitId: string) {
  const rows = await readAs(home().user, (tx) =>
    tx
      .select()
      .from(auditEntryProbe)
      .where(
        and(
          eq(auditEntryProbe.entityId, gateVisitId),
          eq(auditEntryProbe.fieldName, 'gate_out_at'),
        ),
      ),
  );
  return rows.map((row) => row.afterValue);
}

async function onSite(branchId = home().branch.id) {
  const caller = await callerWith(home().user);
  const page = await readOnSiteVisits(
    { ...caller, ports: optionsFor(receipts).ports },
    branchId,
    {},
  );
  return { visitIds: page.rows.map((row) => row.id), total: page.total };
}

describe('gate-in of a vehicle whose earlier delivery was voided', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1205 TC1 takes the voided visit off the site, so the vehicle counts once', async () => {
    const replaced = receipts.add('submitted');
    const oldVisit = await visitOnSite([replaced]);
    receipts.void(replaced);

    const { gateVisitId } = await recordGateIn();

    expect(await onSite()).toEqual({ visitIds: [gateVisitId], total: 1 });
    const links = await linksOf(oldVisit);
    expect(links.map((link) => link.onSite)).toEqual([false]);
  });

  it('#1205 TC2 keeps a visit that still brings a live delivery', async () => {
    const replaced = receipts.add('submitted');
    const oldVisit = await visitOnSite([replaced, receipts.add('submitted')]);
    receipts.void(replaced);

    const { gateVisitId } = await recordGateIn();

    expect(await onSite()).toEqual({ visitIds: [gateVisitId, oldVisit], total: 2 });
  });

  it('#1205 TC2 keeps a visit with a delivery that cannot be seen', async () => {
    const oldVisit = await visitOnSite([uuidv7()]);

    await recordGateIn();

    expect((await linksOf(oldVisit)).map((link) => link.onSite)).toEqual([true]);
  });

  it('#1205 TC3 keeps the visits of another vehicle and of another branch', async () => {
    const [replacedHere, replacedThere] = [receipts.add('voided'), receipts.add('voided')];
    const otherVehicle = await visitOnSite([replacedHere], { vehicleRef: 'TRK-9000' });
    const elsewhere = await visitOnSite([replacedThere], { branchId: home().otherBranch.id });

    const { gateVisitId } = await recordGateIn();

    const { visitIds, total } = await onSite();
    expect(total).toBe(2);
    expect(new Set(visitIds)).toEqual(new Set([gateVisitId, otherVehicle]));
    expect((await onSite(home().otherBranch.id)).visitIds).toEqual([elsewhere]);
  });

  it('#1205 TC4 audits the gate-out once, and a repeat of the command changes nothing', async () => {
    const oldVisit = await visitOnSite([receipts.add('voided')]);
    const body = gateInBody([receipts.add('submitted')]);

    const first = await recordGateIn(body);
    const repeated = await recordGateIn(body);

    expect(repeated).toEqual(first);
    expect(await auditedGateOuts(oldVisit)).toEqual([first.gateInAt]);
    expect(await onSite()).toEqual({ visitIds: [first.gateVisitId], total: 1 });
  });

  it('#1205 TC4 leaves one gate-out when a guard records it at the same moment', async () => {
    const oldVisit = await visitOnSite([receipts.add('voided')]);
    const caller = await callerWith(home().user);

    const [gateIn] = await Promise.allSettled([
      recordGateIn(),
      executeCommand(caller, recordGateOutCommand({ branchId: home().branch.id }), {
        commandId: uuidv7(),
        businessDate: '2026-12-07',
        gateVisitId: oldVisit,
      }),
    ]);

    expect(gateIn.status).toBe('fulfilled');
    expect(await auditedGateOuts(oldVisit)).toHaveLength(1);
    const links = await linksOf(oldVisit);
    expect(links.map((link) => link.version)).toEqual([2]);
  });
});
