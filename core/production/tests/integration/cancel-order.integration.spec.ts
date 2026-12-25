import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { cancelMaterialRequestCommand, releaseReservationsCommand } from '@loomtiq/inventory';
import { deriveCommandId } from '@loomtiq/write';
import { productionOrder } from '../../infra/order-schema';
import type { ProductionPorts } from '../../index';
import {
  inventoryPorts,
  runInInventory,
  storedRequests,
  wiredToInventory,
} from './inventory-fixture';
import { planner, publish, saveDraft, storedEvents, storedOrders } from './order-command-fixture';
import { asPlanner, branchOf, insertStatusEvent } from './order-fixture';
import {
  ALL_KEYS,
  author,
  items,
  orders,
  otherBranch,
  refusalOf,
  requestBy,
} from './recipe-command-fixture';
import { database, home } from './recipe-fixture';
import { allocate, closeRequest, issue, receive } from './stock-fixture';

let wired: Awaited<ReturnType<typeof wiredToInventory>>;

const cancel = (body: object, ports: ProductionPorts = wired.ports) =>
  orders(ports).cancel(planner(), { reasonCode: 'no_longer_needed', ...body });

const nextStep = (orderId: string, expectedVersion: number) => ({
  commandId: uuidv7(),
  orderId,
  expectedVersion,
});

async function saveNewDraft() {
  const { recipeVersionId } = await publish();
  return saveDraft(wired, { recipeVersionId });
}

/** A released order, the body of its next step, and its material request. */
async function releaseNewOrder() {
  const { data: released } = await orders(wired.ports).release(planner(), await saveNewDraft());
  const [request] = await storedRequests();
  if (request === undefined) {
    throw new Error('the release raised no request');
  }
  return { body: nextStep(released.orderId, released.version), request };
}

/** A released order with 100 kilograms of the binder held for it. */
async function releaseWithHeldStock() {
  await receive(items.binder.id, '100');
  const { body, request } = await releaseNewOrder();
  const [reservationId] = await allocate(request.lines.map(({ lineId }) => lineId));
  if (reservationId === undefined) {
    throw new Error('inventory held no stock');
  }
  const { materialRequestId } = request;
  return { body, request, toIssue: { materialRequestId, reservationId, value: '40' } };
}

/** A promise and the function that keeps it. */
function signal() {
  let give = () => {};
  const given = new Promise<void>((resolve) => {
    give = resolve;
  });
  return { given, give };
}

/** Long enough for a command that was just sent to come to the lock it has to wait for. */
const reachTheLock = () => new Promise((resolve) => setTimeout(resolve, 200));

const orderRow = (orderId: string) => eq(productionOrder.id, orderId);

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
});

describe('cancelling an order', () => {
  it('#1501 TC1 cancels the order and its request, and frees the stock held for it', async () => {
    const { body } = await releaseWithHeldStock();
    expect(await storedRequests()).toMatchObject([
      { state: 'open', lines: [{ allocated: { value: '100' } }, { allocated: { value: '0' } }] },
    ]);
    const { data: cancelled } = await cancel(body);
    expect(cancelled).toEqual({
      commandId: body.commandId,
      orderId: body.orderId,
      status: 'cancelled',
      version: 3,
    });
    expect(await storedOrders()).toMatchObject([{ status: 'cancelled', version: 3 }]);
    expect(await storedRequests()).toMatchObject([
      { state: 'cancelled', lines: [{ allocated: { value: '0' } }, { allocated: { value: '0' } }] },
    ]);
  });

  it('#1501 TC1 cancels a draft without any right or port of inventory', async () => {
    const body = { ...(await saveNewDraft()), reasonCode: 'entered_in_error' };
    const { lookupItems } = wired.ports;
    const { data: cancelled } = await orders({ lookupItems }).cancel(
      requestBy(author(), ALL_KEYS),
      body,
    );
    expect(cancelled).toMatchObject({ status: 'cancelled', version: 2 });
    expect(await storedOrders()).toMatchObject([{ status: 'cancelled', number: null }]);
  });

  it('#1501 TC2 refuses the cancel when a store issues first, and leaves order and request as they are', async () => {
    const { body, request, toIssue } = await releaseWithHeldStock();
    const issued = signal();
    const mayCommit = signal();
    const issuing = issue(toIssue, {
      requestIssued: async (tx) => {
        issued.give();
        await mayCommit.given;
        await tx.select().from(productionOrder).where(orderRow(body.orderId)).for('update');
      },
    });
    await issued.given;
    const cancelling = refusalOf(cancel(body));
    await reachTheLock();
    mayCommit.give();
    await issuing;
    expect(await cancelling).toMatchObject({
      code: 'order_already_started',
      fields: [{ field: 'orderId', message: expect.stringContaining(request.number) }],
    });
    expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
  });

  it('#1501 TC2 refuses the issue of a store when the cancel comes first', async () => {
    const { body, toIssue } = await releaseWithHeldStock();
    const cancelled = signal();
    const mayCommit = signal();
    const cancelling = cancel(body, {
      ...wired.ports,
      cancelMaterialRequest: async (call) => {
        const written = await wired.ports.cancelMaterialRequest(call);
        cancelled.give();
        await mayCommit.given;
        return written;
      },
    });
    await cancelled.given;
    const issuing = refusalOf(issue(toIssue));
    await reachTheLock();
    mayCommit.give();
    await cancelling;
    expect(await issuing).toMatchObject({
      fields: [{ field: 'materialRequestId', message: expect.stringContaining('cancelled') }],
    });
    expect(await storedRequests()).toMatchObject([
      { state: 'cancelled', lines: [{ issued: { value: '0' } }, { issued: { value: '0' } }] },
    ]);
  });

  it('#1501 TC2 asks to try again when a store lets a hold go at that moment', async () => {
    const { body, toIssue } = await releaseWithHeldStock();
    const released = signal();
    const mayCommit = signal();
    const release = releaseReservationsCommand({
      branchId: branchOf(home()),
      ports: inventoryPorts,
    });
    const slowRelease: typeof release = {
      ...release,
      handle: async (session) => {
        const written = await release.handle(session);
        released.give();
        await mayCommit.given;
        return written;
      },
    };
    const reservationIds = [toIssue.reservationId];
    const releasing = runInInventory(slowRelease, { reservationIds, reasonCode: 'not_needed' });
    await released.given;
    const cancelling = refusalOf(cancel(body));
    await reachTheLock();
    mayCommit.give();
    await releasing;
    expect(await cancelling).toMatchObject({ code: 'write_conflict_retry' });
    expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
    await cancel(body);
    expect(await storedRequests()).toMatchObject([{ state: 'cancelled' }]);
  });

  it('#1501 TC2 asks to try again when the order got another request between the two locks', async () => {
    const { body } = await releaseNewOrder();
    const changing: ProductionPorts = {
      ...wired.ports,
      holdMaterialRequest: async (tx, wanted) => {
        const change = { materialRequestId: uuidv7() };
        await asPlanner((other) =>
          other.update(productionOrder).set(change).where(orderRow(body.orderId)),
        );
        return wired.ports.holdMaterialRequest(tx, wanted);
      },
    };
    expect(await refusalOf(cancel(body, changing))).toMatchObject({ code: 'write_conflict_retry' });
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
  });

  it.each(['first_issue', 'first_dispensing', 'first_output'])(
    '#1501 TC3 names the %s that started the order',
    async (reason) => {
      const { body } = await releaseNewOrder();
      await asPlanner(async (tx) => {
        const { orderId } = body;
        await tx.update(productionOrder).set({ status: 'in_progress' }).where(orderRow(orderId));
        const event = { orderId, fromStatus: 'released', toStatus: 'in_progress', reason };
        await insertStatusEvent(tx, home(), { ...event, movementId: uuidv7() });
      });
      expect(await refusalOf(cancel(body))).toMatchObject({
        code: 'order_already_started',
        fields: [{ message: expect.stringContaining(reason) }],
      });
      expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
    },
  );

  it('#1501 TC4 takes no further step on a cancelled order', async () => {
    const draft = await saveNewDraft();
    await cancel(draft);
    const body = nextStep(draft.orderId, 2);
    expect(await refusalOf(cancel(body))).toMatchObject({
      code: 'order_step_not_allowed',
      fields: [{ message: expect.stringContaining('cancelled to cancelled') }],
    });
    const releasing = orders(wired.ports).release(planner(), nextStep(draft.orderId, 2));
    expect(await refusalOf(releasing)).toMatchObject({ code: 'order_step_not_allowed' });
    expect(await storedOrders()).toMatchObject([{ status: 'cancelled', version: 2 }]);
  });

  it('#1501 TC5 keeps the reason and the person on the event', async () => {
    const draft = await saveNewDraft();
    const body = { ...draft, reasonCode: 'material_not_available' };
    await cancel(body);
    expect(await storedEvents()).toMatchObject([
      { reason: 'saved' },
      {
        fromStatus: 'draft',
        toStatus: 'cancelled',
        reason: 'cancelled',
        reasonCode: 'material_not_available',
        createdBy: author().id,
        createdByName: author().email,
      },
    ]);
  });

  it('#1501 TC5 needs the right to cancel orders', async () => {
    const draft = { ...(await saveNewDraft()), reasonCode: 'no_longer_needed' };
    const others = ALL_KEYS.filter((key) => key !== 'production.order.cancel');
    await expect(orders(wired.ports).cancel(requestBy(author(), others), draft)).rejects.toThrow(
      'production.order.cancel',
    );
  });

  it('#1501 TC6 cancels the request once when the cancel is sent again', async () => {
    const { body } = await releaseNewOrder();
    const sent: string[] = [];
    const listening: ProductionPorts = {
      ...wired.ports,
      cancelMaterialRequest: (call) => {
        sent.push(call.command.commandId);
        return wired.ports.cancelMaterialRequest(call);
      },
    };
    const first = await cancel(body, listening);
    expect(await cancel(body, listening)).toEqual(first);
    expect(sent).toEqual([deriveCommandId(body.commandId, 'cancel_material_request')]);
    expect(await storedEvents()).toHaveLength(3);
  });

  it('#1501 cancels an order whose request is closed already', async () => {
    const { body, request } = await releaseNewOrder();
    const { materialRequestId, version } = request;
    await closeRequest({ materialRequestId, version });
    expect(await cancel(body)).toMatchObject({ ['data']: { status: 'cancelled' } });
    expect(await storedRequests()).toMatchObject([{ state: 'closed', version: 2 }]);
  });

  it('#1501 leaves the cancel of the request to the order: the store itself is refused', async () => {
    const { body, request } = await releaseNewOrder();
    const { materialRequestId, version: expectedVersion } = request;
    const byStore = cancelMaterialRequestCommand({ branchId: branchOf(home()) });
    const sent = { materialRequestId, expectedVersion, reasonCode: 'not_needed' };
    expect(await refusalOf(runInInventory(byStore, sent))).toMatchObject({
      fields: [{ field: 'materialRequestId' }],
    });
    await cancel(body);
    expect(await storedRequests()).toMatchObject([{ state: 'cancelled' }]);
  });

  it('#1501 stops at an order that names a request its branch does not have', async () => {
    const { body } = await releaseNewOrder();
    const without: ProductionPorts = { ...wired.ports, holdMaterialRequest: async () => null };
    await expect(cancel(body, without)).rejects.toThrow('has no material request');
    expect(await storedOrders()).toMatchObject([{ status: 'released' }]);
  });

  it('#1501 changes nothing without the right to cancel the request', async () => {
    const { body } = await releaseNewOrder();
    const withoutInventory = requestBy(author(), ALL_KEYS);
    const attempt = orders(wired.ports).cancel(withoutInventory, {
      ...body,
      reasonCode: 'no_longer_needed',
    });
    await expect(attempt).rejects.toThrow('inventory.material-request.cancel');
    expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
  });

  it('#1501 refuses an order that changed since it was read', async () => {
    const { body } = await releaseNewOrder();
    expect(await refusalOf(cancel({ ...body, expectedVersion: 1 }))).toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 2 },
    });
  });

  it('#1501 does not find an order of another branch', async () => {
    const { body } = await releaseNewOrder();
    const elsewhere = requestBy(author(), undefined, otherBranch());
    const attempt = orders(wired.ports).cancel(elsewhere, {
      ...body,
      reasonCode: 'no_longer_needed',
    });
    expect(await refusalOf(attempt)).toMatchObject({ code: 'order_not_found' });
    expect(await storedRequests()).toMatchObject([{ state: 'open' }]);
  });
});
