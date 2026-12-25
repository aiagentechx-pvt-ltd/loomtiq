import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { PRODUCTION_ORDER_DOCUMENT_TYPE } from '@loomtiq/inventory';
import { asUser, auditEntryProbe } from '@loomtiq/testing';
import { ORDER_DOCUMENT_TYPE } from '../../application/held-order';
import { productionOrder } from '../../infra/order-schema';
import { noteRequestIssued } from '../../index';
import { storedRequests, wiredToInventory } from './inventory-fixture';
import { storedEvents, storedOrders, type Wired } from './order-command-fixture';
import { asPlanner, insertOrder } from './order-fixture';
import { author, refusalOf } from './recipe-command-fixture';
import { database, otherTenant } from './recipe-fixture';
import { issue, releaseWithHeldStock } from './stock-fixture';

let wired: Wired;

const issueToOrder = (toIssue: Parameters<typeof issue>[0]) =>
  issue(toIssue, { requestIssued: noteRequestIssued });

const setStatus = (status: string) => asPlanner((tx) => tx.update(productionOrder).set({ status }));

const issuedOfFirstLine = async () => (await storedRequests())[0]?.lines[0]?.issued.value;

beforeEach(async () => {
  await database.reset();
  wired = await wiredToInventory();
});

describe('a store issues against the request of an order', () => {
  it('#1502 TC1 starts a released order, with the movement and the person on its event', async () => {
    const { body, toIssue } = await releaseWithHeldStock(wired);
    const { movementId } = await issueToOrder(toIssue);
    expect(await storedOrders()).toMatchObject([{ status: 'in_progress', version: 3 }]);
    const [, , started, ...others] = await storedEvents();
    expect(others).toEqual([]);
    expect(started).toMatchObject({
      orderId: body.orderId,
      fromStatus: 'released',
      toStatus: 'in_progress',
      reason: 'first_issue',
      movementId,
      createdBy: author().id,
      createdByName: author().email,
    });
  });

  it('#1502 TC1 audits the start of the order', async () => {
    const { body, toIssue } = await releaseWithHeldStock(wired);
    await issueToOrder(toIssue);
    const audits = await asPlanner((tx) =>
      tx.select().from(auditEntryProbe).where(eq(auditEntryProbe.entityId, body.orderId)),
    );
    expect(audits).toContainEqual(
      expect.objectContaining({
        entity: 'production_order',
        fieldName: 'status',
        beforeValue: 'released',
        afterValue: 'in_progress',
      }),
    );
  });

  it('#1502 TC2 changes nothing on an order that has started', async () => {
    const { toIssue } = await releaseWithHeldStock(wired);
    await issueToOrder(toIssue);
    const before = await storedOrders();
    await issueToOrder(toIssue);
    expect(await storedOrders()).toEqual(before);
    expect(await storedEvents()).toHaveLength(3);
    expect(await issuedOfFirstLine()).toBe('80');
  });

  it.each([
    ['no document', null],
    ['a document of another type', { type: 'doc_a', id: uuidv7(), code: 'DOC-1' }],
    ['an order type without an id', { type: ORDER_DOCUMENT_TYPE, id: null, code: 'PO-9' }],
  ])('#1502 TC3 ignores a request that serves %s', async (_case, forDocument) => {
    const { request, toIssue } = await releaseWithHeldStock(wired);
    expect(request.forDocument).toMatchObject({ type: ORDER_DOCUMENT_TYPE });
    await issue(toIssue, {
      requestIssued: (tx, event) => noteRequestIssued(tx, { ...event, forDocument }),
    });
    expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
    expect(await issuedOfFirstLine()).toBe('40');
  });

  it.each(['completed', 'closed', 'cancelled'])(
    '#1502 TC4 refuses the issue when the order is %s, and nothing is issued',
    async (status) => {
      const { toIssue } = await releaseWithHeldStock(wired);
      await setStatus(status);
      expect(await refusalOf(issueToOrder(toIssue))).toMatchObject({
        code: 'order_step_not_allowed',
        fields: [
          {
            field: 'materialRequestId',
            message: expect.stringContaining(`PO-00001: issue on ${status}`),
          },
        ],
      });
      expect(await issuedOfFirstLine()).toBe('0');
      expect(await storedEvents()).toHaveLength(2);
    },
  );

  it('#1502 TC5 refuses the issue for an order of another tenant, and leaves that order as it is', async () => {
    const { toIssue } = await releaseWithHeldStock(wired);
    const tenant = otherTenant();
    const { materialRequestId } = toIssue;
    const released = { status: 'released', number: 'PO-7', materialRequestId };
    const orderId = await asUser(database, tenant.users.corporate, (tx) =>
      insertOrder(tx, tenant, released),
    );
    const forDocument = { type: ORDER_DOCUMENT_TYPE, id: orderId, code: 'PO-7' };
    const issuing = issue(toIssue, {
      requestIssued: (tx, event) => noteRequestIssued(tx, { ...event, forDocument }),
    });
    expect(await refusalOf(issuing)).toMatchObject({ code: 'order_not_found' });
    expect(await issuedOfFirstLine()).toBe('0');
    expect(
      await asUser(database, tenant.users.corporate, (tx) => tx.select().from(productionOrder)),
    ).toMatchObject([{ id: orderId, status: 'released' }]);
  });

  it('#1502 TC3 refuses a request that is not the one of the order it names', async () => {
    const { toIssue } = await releaseWithHeldStock(wired);
    await asPlanner((tx) => tx.update(productionOrder).set({ materialRequestId: uuidv7() }));
    expect(await refusalOf(issueToOrder(toIssue))).toMatchObject({ code: 'order_not_found' });
    expect(await storedOrders()).toMatchObject([{ status: 'released', version: 2 }]);
    expect(await issuedOfFirstLine()).toBe('0');
  });

  it('#1502 names an order as inventory does', () => {
    expect(ORDER_DOCUMENT_TYPE).toBe(PRODUCTION_ORDER_DOCUMENT_TYPE);
  });
});
