import { and, eq, inArray, sql } from 'drizzle-orm';
import { dispatchErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { executeCommand, WriteErrorCode } from '@loomtiq/write';
import { cancelDispatchCommand, createDispatchCommand, lookupDispatch } from '../../index';
import { dispatch, dispatchLine } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  FakeStock,
  HOST_BUSINESS_DATE,
} from './create-dispatch-fixture';
import { branchOf, database, home, insertDispatch } from './dispatch-fixture';
import {
  businessDateOf,
  FakeShipping,
  gateOutWith,
  readyDispatch,
  refusalCodeOf,
} from './dispatch-gate-out-fixture';

const WAIT_MS = 250;
const START_TIMEOUT_MS = 10_000;
const CANCEL_REASON = 'Entered for the wrong customer';

let stock: FakeStock;
let shipping: FakeShipping;

beforeEach(async () => {
  await database.reset();
  await createSeries();
  stock = new FakeStock();
  shipping = new FakeShipping(stock);
});

const cancelBodyOf = (dispatchId: string, overrides: object = {}) => ({
  commandId: uuidv7(),
  businessDate: HOST_BUSINESS_DATE,
  dispatchId,
  expectedVersion: 1,
  reason: CANCEL_REASON,
  ...overrides,
});

async function cancel(
  body: object,
  {
    granted = ALL_KEYS,
    branchId = branchOf(home()),
  }: { granted?: string[]; branchId?: string } = {},
) {
  const command = cancelDispatchCommand({ branchId });
  return executeCommand(await callerWith(home().users.corporate, granted), command, body);
}

const gateOut = (dispatchId: string) =>
  gateOutWith(shipping, { commandId: uuidv7(), businessDate: HOST_BUSINESS_DATE, dispatchId });

async function stored(dispatchId: string) {
  const rows = await asUser(database, home().users.corporate, (tx) =>
    tx.select().from(dispatch).where(eq(dispatch.id, dispatchId)),
  );
  return rows[0];
}

function storedLines(dispatchId: string) {
  return asUser(database, home().users.corporate, (tx) =>
    tx.select().from(dispatchLine).where(eq(dispatchLine.dispatchId, dispatchId)),
  );
}

/**
 * The audited after-values of what a cancel changes, as `field=value`. Read as text to stay exact.
 * The write path's own `write_outcome` row is left out: the test is about the cancel's fields.
 */
const CANCEL_FIELDS = ['status', 'cancel_reason'];

function auditedDispatchUpdates() {
  return asUser(database, home().users.corporate, async (tx) => {
    const rows = await tx
      .select({
        field: auditEntryProbe.fieldName,
        after: sql<string | null>`${auditEntryProbe.afterValue} #>> '{}'`,
      })
      .from(auditEntryProbe)
      .where(
        and(
          eq(auditEntryProbe.entity, 'dispatch'),
          eq(auditEntryProbe.action, 'update'),
          inArray(auditEntryProbe.fieldName, CANCEL_FIELDS),
        ),
      );
    return rows.map((row) => `${row.field}=${row.after}`).sort();
  });
}

async function loosePieces(stockKeyId: string, quantity: string) {
  return readyDispatch(stock, [
    { kind: 'stock', stockKeyId, quantity: { value: quantity, unit: 'H87' } },
  ]);
}

describe('cancel a ready dispatch', () => {
  it('#980 TC1 cancels a ready dispatch, keeps its lines, frees its stock and audits the reason once', async () => {
    const key = stock.addKey({ onHand: '100' });
    const { dispatchId } = await loosePieces(key, '100');
    const takenAgain = createDispatchCommand({
      branchId: branchOf(home()),
      ports: stock.ports(),
      businessDateOf,
    });
    const createAgain = async () =>
      executeCommand(await callerWith(home().users.corporate), takenAgain, {
        commandId: uuidv7(),
        businessDate: HOST_BUSINESS_DATE,
        customerName: 'Customer B',
        customerReference: 'ORD-0002',
        vehicleRef: 'TRK-4472',
        driverName: 'Driver B',
        lines: [{ kind: 'stock', stockKeyId: key, quantity: { value: '100', unit: 'H87' } }],
      });
    expect(await refusalCodeOf(createAgain())).toBe(dispatchErrors.stockOnOtherDispatches.code);

    const body = cancelBodyOf(dispatchId);
    const cancelled = await cancel(body);

    expect(cancelled.data).toEqual({ commandId: body.commandId, dispatchId, version: 2 });
    expect(await stored(dispatchId)).toMatchObject({ status: 'cancelled', version: 2 });
    expect(await storedLines(dispatchId)).toHaveLength(1);
    expect(await auditedDispatchUpdates()).toEqual([
      'cancel_reason=' + CANCEL_REASON,
      'status=cancelled',
    ]);
    expect(shipping.stockCommands).toHaveLength(0);
    const next = await createAgain();
    expect(next.data).toMatchObject({ number: 'DSP-00002', passNumber: 'GP-00002' });
  });

  it('#980 TC2 refuses a shipped dispatch and a cancelled one, and changes nothing', async () => {
    const shippedKey = stock.addKey();
    const shippedMade = await loosePieces(shippedKey, '10');
    await gateOut(shippedMade.dispatchId);
    const cancelledKey = stock.addKey();
    const cancelledMade = await loosePieces(cancelledKey, '10');
    await cancel(cancelBodyOf(cancelledMade.dispatchId));
    const shippedBefore = await stored(shippedMade.dispatchId);
    const cancelledBefore = await stored(cancelledMade.dispatchId);

    const shippedCode = await refusalCodeOf(
      cancel(cancelBodyOf(shippedMade.dispatchId, { expectedVersion: 2 })),
    );
    const cancelledCode = await refusalCodeOf(
      cancel(cancelBodyOf(cancelledMade.dispatchId, { expectedVersion: 2 })),
    );

    expect(shippedCode).toBe(dispatchErrors.dispatchAlreadyShipped.code);
    expect(cancelledCode).toBe(dispatchErrors.dispatchCancelled.code);
    expect(await stored(shippedMade.dispatchId)).toEqual(shippedBefore);
    expect(await stored(cancelledMade.dispatchId)).toEqual(cancelledBefore);
  });

  it('#980 TC2 refuses a version that is not the one read, and an unknown dispatch or one of another branch', async () => {
    const { dispatchId } = await loosePieces(stock.addKey(), '10');
    const otherBranch = home().branches[1];
    if (!otherBranch) {
      throw new Error('the fixture needs a second branch');
    }
    const elsewhere = await asUser(database, home().users.corporate, (tx) =>
      insertDispatch(tx, home(), {
        branchId: otherBranch.id,
        number: 'DSP-90001',
        passNumber: 'GP-90001',
      }),
    );

    await expect(cancel(cancelBodyOf(dispatchId, { expectedVersion: 2 }))).rejects.toMatchObject({
      code: WriteErrorCode.conflict,
    });
    expect(await refusalCodeOf(cancel(cancelBodyOf(uuidv7())))).toBe(
      dispatchErrors.dispatchNotFound.code,
    );
    expect(await refusalCodeOf(cancel(cancelBodyOf(elsewhere)))).toBe(
      dispatchErrors.dispatchNotFound.code,
    );
    expect(await stored(dispatchId)).toMatchObject({ status: 'ready', version: 1 });
    expect((await stored(elsewhere))?.status).toBe('ready');
    expect(await auditedDispatchUpdates()).toEqual([]);
  });

  it('#980 TC2 refuses a blank reason', async () => {
    const { dispatchId } = await loosePieces(stock.addKey(), '10');

    await expect(cancel(cancelBodyOf(dispatchId, { reason: '   ' }))).rejects.toMatchObject({
      code: WriteErrorCode.invalid,
    });
    expect((await stored(dispatchId))?.status).toBe('ready');
  });

  it('#980 TC3 lets a gate-out that holds the lock finish first, and the cancel waits and is refused as shipped', async () => {
    const unitId = stock.addUnit([stock.addKey({ onHand: '30' })]);
    const { dispatchId } = await readyDispatch(stock, [{ kind: 'unit', handlingUnitId: unitId }]);
    let release = () => {};
    shipping.hold = new Promise((resolve) => {
      release = resolve;
    });

    const gatingOut = gateOut(dispatchId);
    let cancelling: Promise<string> | undefined;
    let isCancelDone = false;
    try {
      await vi.waitFor(() => expect(shipping.unitCommands).toHaveLength(1), {
        timeout: START_TIMEOUT_MS,
      });
      cancelling = refusalCodeOf(cancel(cancelBodyOf(dispatchId))).finally(() => {
        isCancelDone = true;
      });
      await new Promise((resolve) => setTimeout(resolve, WAIT_MS));
      expect(isCancelDone).toBe(false);
    } finally {
      release();
    }
    await gatingOut;

    expect(await cancelling).toBe(dispatchErrors.dispatchAlreadyShipped.code);
    expect(await stored(dispatchId)).toMatchObject({ status: 'shipped' });
    expect(shipping.movementIds).toHaveLength(1);
  });

  it('#980 TC3 lets exactly one of a cancel and a gate-out sent at once win', async () => {
    const { dispatchId } = await loosePieces(stock.addKey(), '10');

    const [cancelled, gated] = await Promise.allSettled([
      cancel(cancelBodyOf(dispatchId)),
      gateOut(dispatchId),
    ]);

    expect([cancelled.status, gated.status].sort()).toEqual(['fulfilled', 'rejected']);
    const after = await stored(dispatchId);
    if (cancelled.status === 'fulfilled') {
      expect(after?.status).toBe('cancelled');
      expect(shipping.movementIds).toHaveLength(0);
    } else {
      expect(after?.status).toBe('shipped');
      expect(shipping.movementIds).toHaveLength(1);
    }
  });

  it('#980 TC4 refuses the pass of a cancelled dispatch at the gate, posts no stock, and a lookup still shows it cancelled', async () => {
    const { dispatchId, number } = await loosePieces(stock.addKey(), '10');
    await cancel(cancelBodyOf(dispatchId));

    const code = await refusalCodeOf(gateOut(dispatchId));

    expect(code).toBe(dispatchErrors.dispatchCancelled.code);
    expect(shipping.stockCommands).toHaveLength(0);
    expect(shipping.movementIds).toHaveLength(0);
    const user = home().users.corporate;
    const found = await lookupDispatch(
      {
        db: database.app,
        auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
        resolver: database.resolver,
        personNames: (_tx, ids) => Promise.resolve(new Map(ids.map((id) => [id, 'Clerk A']))),
        branchNames: (_tx, ids) =>
          Promise.resolve(new Map(ids.map((id) => [id, 'Riverside plant']))),
      },
      { code: number },
    );
    expect(found.dispatch).toMatchObject({ dispatchId, status: 'cancelled', version: 2 });
  });

  it('#980 TC5 returns the stored result for the same command, even after the cancel, and refuses another payload', async () => {
    const { dispatchId } = await loosePieces(stock.addKey(), '10');
    const body = cancelBodyOf(dispatchId);

    const first = await cancel(body);
    const again = await cancel(body);

    expect(again.data).toEqual(first.data);
    expect(await auditedDispatchUpdates()).toHaveLength(2);
    await expect(cancel({ ...body, reason: 'Another reason' })).rejects.toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('#980 TC5 refuses a caller without the dispatch key and a branch outside the scope', async () => {
    const { dispatchId } = await loosePieces(stock.addKey(), '10');
    const refused = { code: 'AUTH-005' };

    await expect(
      cancel(cancelBodyOf(dispatchId), { granted: ['shipping.gate-out.save'] }),
    ).rejects.toMatchObject(refused);
    await expect(cancel(cancelBodyOf(dispatchId), { branchId: uuidv7() })).rejects.toMatchObject(
      refused,
    );
    expect(await stored(dispatchId)).toMatchObject({ status: 'ready', version: 1 });
    expect(await auditedDispatchUpdates()).toEqual([]);
  });
});
