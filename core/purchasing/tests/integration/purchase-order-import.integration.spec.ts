import { eq } from 'drizzle-orm';
import { orderImportErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { executeCommand } from '@loomtiq/write';
import {
  importPurchaseOrderCommand,
  purchaseOrderApprove,
  purchaseOrderSave,
  purchaseOrderSourceCommandId,
  type PurchasingCommandOptions,
} from '../../index';
import { permissionKey } from '@loomtiq/auth';
import { purchaseOrder, purchaseOrderLine } from '../../infra/schema';
import {
  ALL_KEYS,
  auditedValues,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  orderLineOf,
  readAs,
} from './command-fixture';

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');
const source = { systemKey: 'oms', externalId: '4500001' };

function importBody(overrides = {}) {
  return {
    commandId: purchaseOrderSourceCommandId(source),
    supplierId,
    orderDate: '2026-12-01',
    currency: null,
    note: null,
    source,
    lines: [orderLineOf(itemId, '10', 'EA'), orderLineOf(itemId, '5', 'KG')],
    ...overrides,
  };
}

async function importOrder(body: object, granted: readonly string[] = ALL_KEYS) {
  const at = home();
  const caller = await callerWith(at.user, granted);
  return executeCommand(
    caller,
    importPurchaseOrderCommand(optionsFor(at, directory, { granted })),
    body,
  );
}

function storedOrders() {
  return readAs(home().user, async (tx) => ({
    orders: await tx.select().from(purchaseOrder),
    lines: await tx.select().from(purchaseOrderLine),
  }));
}

describe('importing one purchase order', () => {
  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
  });

  it('#286 TC1 makes one confirmed numbered order with audit rows for the save, the confirm and the import', async () => {
    const result = await importOrder(importBody());
    const stored = await storedOrders();
    expect(stored.orders).toHaveLength(1);
    expect(stored.orders[0]).toMatchObject({
      id: result.data.purchaseOrderId,
      status: 'confirmed',
      number: result.data.number,
      sourceSystemKey: 'oms',
      sourceExternalId: '4500001',
    });
    expect(result.data.number).toMatch(/^PO-/);
    expect(stored.lines).toHaveLength(2);
    const statuses = await auditedValues(home().user, result.data.purchaseOrderId, 'status');
    expect(statuses).toEqual(['draft', 'confirmed', 'confirmed']);
  });

  it('#286 TC2 returns the same result for the same input and keeps one order', async () => {
    const first = await importOrder(importBody());
    const second = await importOrder(importBody());
    expect(second.data).toEqual(first.data);
    expect((await storedOrders()).orders).toHaveLength(1);
  });

  it('#286 TC3 refuses an existing source with a new command id, naming the number, and writes nothing', async () => {
    await importOrder(importBody());
    const before = await storedOrders();
    await expect(importOrder(importBody({ commandId: uuidv7() }))).rejects.toMatchObject({
      refusalCode: orderImportErrors.alreadyArrived.code,
      fields: [{ field: 'source.externalId', message: expect.stringContaining('4500001') }],
    });
    expect(await storedOrders()).toEqual(before);
  });

  it('#27 TC3 makes one order when two imports of one source race', async () => {
    const options = optionsFor(home(), directory);
    let waiting = 0;
    let release: () => void = () => undefined;
    const bothPastTheEarlyRead = new Promise<void>((resolve) => {
      release = resolve;
    });
    const optionsThatWait: PurchasingCommandOptions = {
      ...options,
      ports: {
        ...options.ports,
        lookupSuppliers: async (tx, ids) => {
          waiting += 1;
          if (waiting === 2) release();
          await bothPastTheEarlyRead;
          return options.ports.lookupSuppliers(tx, ids);
        },
      },
    };
    const caller = await callerWith(home().user);
    const importOnce = () =>
      executeCommand(
        caller,
        importPurchaseOrderCommand(optionsThatWait),
        importBody({ commandId: uuidv7() }),
      );
    const outcomes = await Promise.allSettled([importOnce(), importOnce()]);
    const refused = outcomes.filter((outcome) => outcome.status === 'rejected');
    expect(refused).toHaveLength(1);
    expect(refused[0]?.reason).toMatchObject({
      refusalCode: orderImportErrors.alreadyArrived.code,
    });
    expect((await storedOrders()).orders).toHaveLength(1);
  });

  it('#286 TC4 refuses a caller without the approve permission and leaves no draft', async () => {
    const withoutApprove = ALL_KEYS.filter((key) => key !== permissionKey(purchaseOrderApprove));
    expect(withoutApprove).toContain(permissionKey(purchaseOrderSave));
    await expect(importOrder(importBody(), withoutApprove)).rejects.toBeDefined();
    expect((await storedOrders()).orders).toHaveLength(0);
  });

  it('#286 TC6 lets the same source in another tenant make that tenant its own order', async () => {
    const first = await importOrder(importBody());
    const otherTenant = database.fixture.tenants[1];
    const otherCompany = otherTenant?.companies[0];
    const otherBranch = otherTenant?.branches.find(
      (branch) => branch.companyId === otherCompany?.id,
    );
    if (!otherTenant || !otherCompany || !otherBranch) {
      throw new Error('the fixture needs a second tenant with a company and a branch');
    }
    const other = {
      tenant: otherTenant,
      company: otherCompany,
      branch: otherBranch,
      user: otherTenant.users.corporate,
    };
    await createSeries(other);
    const caller = await callerWith(other.user);
    const second = await executeCommand(
      caller,
      importPurchaseOrderCommand(optionsFor(other, directory)),
      importBody(),
    );
    expect(second.data.purchaseOrderId).not.toBe(first.data.purchaseOrderId);
    const own = await readAs(other.user, (tx) =>
      tx.select().from(purchaseOrder).where(eq(purchaseOrder.id, second.data.purchaseOrderId)),
    );
    expect(own).toHaveLength(1);
    expect(own[0]).toMatchObject({ status: 'confirmed', sourceExternalId: '4500001' });
  });
});
