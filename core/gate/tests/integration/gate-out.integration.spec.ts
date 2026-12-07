import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { gateCommandErrors } from '@loomtiq/contracts';
import { executeCommand, WriteError } from '@loomtiq/write';
import { recordGateInCommand, recordGateOutCommand } from '../../index';
import { gateVisit, gateVisitExpectedReceipt } from '../../infra/schema';
import {
  auditedValues,
  callerWith,
  database,
  ExpectedReceipts,
  home,
  optionsFor,
  readAs,
  storeVisit,
} from './gate-fixture';

const receipts = new ExpectedReceipts();

function envelope() {
  return { commandId: uuidv7(), businessDate: '2026-12-07' };
}

async function recordGateIn(expectedReceiptIds: string[]) {
  return executeCommand(await callerWith(home().user), recordGateInCommand(optionsFor(receipts)), {
    ...envelope(),
    vehicleRef: 'TRK-4471',
    driverName: 'Ravi',
    expectedReceiptIds,
  });
}

async function recordGateOut(body: unknown) {
  return executeCommand(
    await callerWith(home().user),
    recordGateOutCommand({ branchId: home().branch.id }),
    body,
  );
}

/** The code of the refusal; any other failure is a test failure. */
async function refusalCodeOf(body: unknown): Promise<string> {
  try {
    await recordGateOut(body);
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody().code;
    }
    throw error;
  }
  throw new Error('the gate-out was not refused');
}

function storedVisit(id: string) {
  return readAs(home().user, async (tx) => {
    const [visit] = await tx.select().from(gateVisit).where(eq(gateVisit.id, id));
    return visit;
  });
}

describe('gate-out', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#117 TC1 stamps the gate-out with the server instant, frees the receipts and audits it', async () => {
    const [first, second] = [receipts.add('submitted'), receipts.add('submitted')];
    const { data: visit } = await recordGateIn([first, second]);
    const before = Date.now();

    const gatedOut = await recordGateOut({ ...envelope(), gateVisitId: visit.gateVisitId });

    const stored = await storedVisit(visit.gateVisitId);
    expect(stored?.gateOutAt?.toISOString()).toBe(gatedOut.data.gateOutAt);
    expect(stored?.gateOutAt?.getTime()).toBeGreaterThanOrEqual(before);
    expect(gatedOut.data).toMatchObject({
      gateVisitId: visit.gateVisitId,
      gateInAt: visit.gateInAt,
    });
    const links = await readAs(home().user, (tx) => tx.select().from(gateVisitExpectedReceipt));
    expect(links).toHaveLength(2);
    expect(links.every((link) => !link.onSite)).toBe(true);
    const audit = await auditedValues(home().user, visit.gateVisitId);
    expect(audit.get('gate_out_at')).toBe(gatedOut.data.gateOutAt);
  });

  it('#117 TC2 lets a new visit name the same expected receipts after the gate-out', async () => {
    const id = receipts.add('submitted');
    const { data: visit } = await recordGateIn([id]);
    await recordGateOut({ ...envelope(), gateVisitId: visit.gateVisitId });

    const again = await recordGateIn([id]);

    expect(again.data.gateVisitId).not.toBe(visit.gateVisitId);
    expect(again.data.gateOutAt).toBeNull();
  });

  it('#117 TC3 refuses a second gate-out as already out and keeps the first instant', async () => {
    const { data: visit } = await recordGateIn([receipts.add('submitted')]);
    const first = await recordGateOut({ ...envelope(), gateVisitId: visit.gateVisitId });

    const code = await refusalCodeOf({ ...envelope(), gateVisitId: visit.gateVisitId });

    expect(code).toBe(gateCommandErrors.gateVisitAlreadyOut.code);
    expect((await storedVisit(visit.gateVisitId))?.gateOutAt?.toISOString()).toBe(
      first.data.gateOutAt,
    );
  });

  it('#117 TC3 lets one guard win when two record the gate-out together', async () => {
    const { data: visit } = await recordGateIn([receipts.add('submitted')]);
    const body = () => ({ ...envelope(), gateVisitId: visit.gateVisitId });

    const outcomes = await Promise.all(
      [body(), body()].map((one) => refusalCodeOf(one).catch(() => 'recorded')),
    );

    expect(outcomes.sort()).toEqual([gateCommandErrors.gateVisitAlreadyOut.code, 'recorded']);
  });

  it('#117 TC4 refuses an unknown id as not found', async () => {
    const code = await refusalCodeOf({ ...envelope(), gateVisitId: uuidv7() });

    expect(code).toBe(gateCommandErrors.gateVisitNotFound.code);
  });

  it('#117 TC4 refuses a visit of another branch as not found and leaves it on site', async () => {
    const elsewhere = await storeVisit(home().user, {
      branchId: home().otherBranch.id,
      expectedReceiptIds: [uuidv7()],
      gateInAt: new Date(),
    });

    const code = await refusalCodeOf({ ...envelope(), gateVisitId: elsewhere });

    expect(code).toBe(gateCommandErrors.gateVisitNotFound.code);
    expect((await storedVisit(elsewhere))?.gateOutAt).toBeNull();
  });

  it('#117 TC5 returns the stored result for the same command id and body', async () => {
    const { data: visit } = await recordGateIn([receipts.add('submitted')]);
    const body = { ...envelope(), gateVisitId: visit.gateVisitId };

    const first = await recordGateOut(body);
    const retry = await recordGateOut(body);

    expect(retry.data).toEqual(first.data);
  });
});
