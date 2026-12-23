import { eq } from 'drizzle-orm';
import { PermissionCatalogue } from '@loomtiq/auth';
import {
  orderImportErrors,
  purchaseOrderResultSchema,
  purchasingCommandErrors,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { InMemoryObjectStorage } from '@loomtiq/files';
import { WriteError } from '@loomtiq/write';
import { PurchaseOrderController } from '../../api/purchase-order.controller';
import { httpWriteFailure } from '../../api/write-error.filter';
import { permissions } from '../../index';
import { purchaseOrder } from '../../infra/schema';
import {
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  orderBody,
  orderLineOf,
  readAs,
  requestAt,
} from './command-fixture';

const directory = new Directory();
const parties = { supplierId: directory.add('SUP-1'), itemId: directory.add('ITEM-1') };

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const requestAtHome = () => requestAt(home().branch.id);

const confirmBody = (purchaseOrderId: string) => ({
  commandId: uuidv7(),
  purchaseOrderId,
  expectedVersion: 1,
});

const storedOrders = () => readAs(home().user, (tx) => tx.select().from(purchaseOrder));

async function storedOrder(id: string) {
  const rows = await readAs(home().user, (tx) =>
    tx.select().from(purchaseOrder).where(eq(purchaseOrder.id, id)),
  );
  return rows[0];
}

/** The status and body the caller gets for a refused request. */
async function refusalOf(attempt: Promise<unknown>) {
  const failure = await attempt.then(
    () => null,
    (error: unknown) => error,
  );
  if (!(failure instanceof WriteError)) {
    throw new Error(`Expected a write refusal, got ${String(failure)}`);
  }
  return httpWriteFailure(failure);
}

describe('purchase order routes through the controller', () => {
  let controller: PurchaseOrderController;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    controller = new PurchaseOrderController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(home(), directory).ports,
      storage: new InMemoryObjectStorage(),
    });
  });

  async function savedOrderId(): Promise<string> {
    const saved = await controller.savePurchaseOrder(requestAtHome(), orderBody(parties));
    return saved.data.purchaseOrderId;
  }

  it('#27 TC1 a buyer with only the save key saves a draft at the active branch', async () => {
    const buyer = requestAt(home().branch.id, ['purchasing.purchase-order.save']);
    const saved = await controller.savePurchaseOrder(buyer, orderBody(parties));
    const result = purchaseOrderResultSchema.parse(saved.data);
    expect(result.status).toBe('draft');
    expect(await storedOrder(result.purchaseOrderId)).toMatchObject({
      status: 'draft',
      number: null,
      branchId: home().branch.id,
    });
  });

  it('#27 TC1 someone with only the approve key confirms the draft and gives it a number', async () => {
    const id = await savedOrderId();
    const approver = requestAt(home().branch.id, ['purchasing.purchase-order.approve']);
    const confirmed = await controller.confirmPurchaseOrder(approver, id, confirmBody(id));
    expect(purchaseOrderResultSchema.parse(confirmed.data)).toMatchObject({
      purchaseOrderId: id,
      status: 'confirmed',
    });
    expect(await storedOrder(id)).toMatchObject({
      status: 'confirmed',
      number: 'PO-00001',
      version: 2,
    });
  });

  it('#27 TC2 returns the stored result when the same save is sent again', async () => {
    const body = orderBody(parties);
    const saved = await controller.savePurchaseOrder(requestAtHome(), body);
    expect(await controller.savePurchaseOrder(requestAtHome(), body)).toEqual(saved);
    expect(await storedOrders()).toHaveLength(1);
  });

  it('#27 TC2 refuses a save that reuses a command id with a changed body', async () => {
    const body = orderBody(parties);
    await controller.savePurchaseOrder(requestAtHome(), body);
    await expect(
      controller.savePurchaseOrder(requestAtHome(), { ...body, note: 'Deliver to gate 2.' }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict', status: 409 });
  });

  it('#27 TC2 returns the stored result when the same confirm is sent again', async () => {
    const id = await savedOrderId();
    const body = confirmBody(id);
    const confirmed = await controller.confirmPurchaseOrder(requestAtHome(), id, body);
    expect(await controller.confirmPurchaseOrder(requestAtHome(), id, body)).toEqual(confirmed);
  });

  it('#27 TC2 refuses a confirm that reuses a command id with a changed body', async () => {
    const id = await savedOrderId();
    const body = confirmBody(id);
    await controller.confirmPurchaseOrder(requestAtHome(), id, body);
    await expect(
      controller.confirmPurchaseOrder(requestAtHome(), id, { ...body, expectedVersion: 2 }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict', status: 409 });
  });

  it('#27 TC3 refuses a confirm whose body id differs from the address', async () => {
    const id = await savedOrderId();
    await expect(
      controller.confirmPurchaseOrder(requestAtHome(), uuidv7(), confirmBody(id)),
    ).rejects.toMatchObject({ code: 'WRITE-001', fields: [{ field: 'purchaseOrderId' }] });
    expect(await storedOrder(id)).toMatchObject({ status: 'draft' });
  });

  it('#27 TC3 refuses a save and a confirm when no branch is active', async () => {
    const id = await savedOrderId();
    await expect(
      controller.savePurchaseOrder(requestAt(null), orderBody(parties)),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    await expect(
      controller.confirmPurchaseOrder(requestAt(null), id, confirmBody(id)),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
  });

  it('#27 TC3 does not find an order of another branch than the active one', async () => {
    const id = await savedOrderId();
    const otherBranch = home().tenant.branches.find((branch) => branch.id !== home().branch.id);
    if (!otherBranch) {
      throw new Error('the fixture needs a second branch');
    }
    await expect(
      controller.confirmPurchaseOrder(requestAt(otherBranch.id), id, confirmBody(id)),
    ).rejects.toMatchObject({ code: 'WRITE-002' });
    expect(await storedOrder(id)).toMatchObject({ status: 'draft', number: null });
  });

  it('#27 TC3 answers too_many_decimals for 2.5 H87 and stores nothing', async () => {
    const body = orderBody(parties, { lines: [orderLineOf(parties.itemId, '2.5', 'H87')] });
    expect(await refusalOf(controller.savePurchaseOrder(requestAtHome(), body))).toMatchObject({
      status: 422,
      body: {
        code: purchasingCommandErrors.tooManyDecimals.code,
        fields: [{ field: 'lines.0.orderedQuantity' }],
      },
    });
    expect(await storedOrders()).toHaveLength(0);
  });

  it('#27 TC3 refuses a second order from the same source document', async () => {
    const source = { systemKey: 'erp', externalId: '4500001' };
    await controller.savePurchaseOrder(requestAtHome(), orderBody(parties, { source }));
    const second = controller.savePurchaseOrder(requestAtHome(), orderBody(parties, { source }));
    expect(await refusalOf(second)).toMatchObject({
      status: 422,
      body: {
        code: orderImportErrors.alreadyArrived.code,
        fields: [{ field: 'source.externalId', message: expect.stringContaining('4500001') }],
      },
    });
    expect(await storedOrders()).toHaveLength(1);
  });
});
