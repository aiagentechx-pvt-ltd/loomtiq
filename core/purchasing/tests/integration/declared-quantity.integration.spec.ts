import { eq } from 'drizzle-orm';
import { PermissionCatalogue } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { InMemoryObjectStorage } from '@loomtiq/files';
import { executeCommand, WriteError } from '@loomtiq/write';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { httpWriteFailure } from '../../api/write-error.filter';
import {
  confirmGoodsReceiptCommand,
  confirmPurchaseOrderCommand,
  permissions,
  saveExpectedReceiptCommand,
  saveGoodsReceiptDraftCommand,
  savePurchaseOrderCommand,
  submitExpectedReceiptCommand,
  voidExpectedReceiptCommand,
} from '../../index';
import { purchaseOrderLine } from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  optionsFor,
  orderBody,
  orderLineOf,
  readAs,
} from './command-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');
const locationId = directory.add('RECV-1');

const declaredBeyond = purchasingCommandErrors.declaredBeyondTolerance;

function requestAtHome(): PurchasingRequest {
  const { user, branch } = home();
  const auth = { tenantId: user.tenantId, userId: user.id, assignment: user.assignment };
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth,
      activeBranchId: branch.id,
    },
  };
}

const receiptLine = (purchaseOrderLineId: string, value: string) => ({
  purchaseOrderLineId,
  quantity: { value, unit: 'H87' },
  supplierLotCode: null,
  units: [],
});

const receiptBody = (lines: object[]) => ({
  commandId: uuidv7(),
  expectedReceiptId: null,
  expectedVersion: null,
  supplierId,
  expectedArrivalDate: '2026-12-05',
  supplierDocumentRef: null,
  vehicleRef: null,
  replaces: null,
  source: null,
  lines,
});

/** A confirmed order of `count` lines of 100 H87 each, and the ids of its lines. */
async function confirmedOrder(count: number): Promise<string[]> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory);
  const body = orderBody(
    { supplierId, itemId },
    { lines: Array.from({ length: count }, () => orderLineOf(itemId, '100', 'H87')) },
  );
  const { data: order } = await executeCommand(caller, savePurchaseOrderCommand(options), body);
  await executeCommand(caller, confirmPurchaseOrderCommand(options), {
    commandId: uuidv7(),
    purchaseOrderId: order.purchaseOrderId,
    expectedVersion: 1,
  });
  const lines = await readAs(at.user, (tx) =>
    tx
      .select({ id: purchaseOrderLine.id })
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, order.purchaseOrderId))
      .orderBy(purchaseOrderLine.lineNumber),
  );
  return lines.map((line) => line.id);
}

async function saveReceipt(lineId: string, value: string) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    saveExpectedReceiptCommand(optionsFor(at, directory)),
    receiptBody([receiptLine(lineId, value)]),
  );
}

async function submitReceipt(expectedReceiptId: string) {
  const at = home();
  return executeCommand(
    await callerWith(at.user),
    submitExpectedReceiptCommand(optionsFor(at, directory)),
    { commandId: uuidv7(), expectedReceiptId, expectedVersion: 1 },
  );
}

const refusedFor = (message: string) => ({
  code: 'WRITE-001',
  refusalCode: declaredBeyond.code,
  fields: [{ field: 'lines.0.quantity', message: `${declaredBeyond.message} (${message})` }],
});

describe('saving refuses a declaration beyond the open quantity and its tolerance', () => {
  let lineIds: string[];
  let lineId: string;

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    lineIds = await confirmedOrder(3);
    lineId = lineIds[0] ?? '';
  });

  it('PUR-T08f TC1 passes 60 then 45, and refuses 60 then 46 naming the numbers', async () => {
    await saveReceipt(lineId, '60');
    expect((await saveReceipt(lineId, '45')).data.version).toBe(1);
    const otherLineId = lineIds[1] ?? '';
    await saveReceipt(otherLineId, '60');
    await expect(saveReceipt(otherLineId, '46')).rejects.toMatchObject(
      refusedFor('46 H87 with 60 already declared, 100 open, 5 percent over allowed'),
    );
  });

  it('PUR-T08f TC2 passes 30 alone: declaring less is not refused', async () => {
    expect((await saveReceipt(lineId, '30')).data.version).toBe(1);
  });

  it('PUR-T08f TC3 does not count a voided receipt of 60', async () => {
    const first = await saveReceipt(lineId, '60');
    await submitReceipt(first.data.expectedReceiptId);
    const at = home();
    await executeCommand(
      await callerWith(at.user),
      voidExpectedReceiptCommand(optionsFor(at, directory)),
      {
        commandId: uuidv7(),
        expectedReceiptId: first.data.expectedReceiptId,
        expectedVersion: 2,
        reason: 'The supplier cancelled the shipment.',
      },
    );
    expect((await saveReceipt(lineId, '105')).data.version).toBe(1);
  });

  it('PUR-T08f TC4 counts a receipt of 60 once, as received, after its goods receipt confirmed', async () => {
    const declared = await saveReceipt(lineId, '60');
    await submitReceipt(declared.data.expectedReceiptId);
    const at = home();
    const caller = await callerWith(at.user);
    const options = optionsFor(at, directory);
    const draft = await executeCommand(caller, saveGoodsReceiptDraftCommand(options), {
      commandId: uuidv7(),
      businessDate: '2026-12-05',
      supplierId,
      expectedReceiptId: declared.data.expectedReceiptId,
      deliveryNoteRef: null,
      vehicleRef: null,
      goodsReceiptId: null,
      expectedVersion: null,
      lines: [
        {
          lineId: null,
          purchaseOrderLineId: lineId,
          countedQuantity: { value: '60', unit: 'H87' },
          toLocationId: locationId,
          lot: null,
          units: [],
          discrepancies: [],
        },
      ],
    });
    // 60 of an open 100 is short beyond tolerance, so someone other than the clerk approves it.
    const approver = at.tenant.users.company[0];
    if (!approver) {
      throw new Error('the fixture needs a company user');
    }
    await executeCommand(await callerWith(approver), confirmGoodsReceiptCommand(options), {
      commandId: uuidv7(),
      businessDate: '2026-12-05',
      goodsReceiptId: draft.data.goodsReceiptId,
      expectedVersion: 1,
    });
    await expect(saveReceipt(lineId, '43')).rejects.toMatchObject(
      refusedFor('43 H87 with 0 already declared, 40 open, 5 percent over allowed'),
    );
    expect((await saveReceipt(lineId, '42')).data.version).toBe(1);
  });

  it('PUR-T08f TC5 counts a draft receipt', async () => {
    await saveReceipt(lineId, '60');
    await expect(saveReceipt(lineId, '46')).rejects.toMatchObject({
      refusalCode: declaredBeyond.code,
    });
  });

  it('PUR-T08f TC6 checks every line and runs as many selects for three lines as for one', async () => {
    const selects = async (lines: string[]): Promise<number> => {
      const spies: { mock: { calls: unknown[] } }[] = [];
      const counting = new Proxy(database.app, {
        get(target, property) {
          if (property !== 'transaction') {
            return Reflect.get(target, property);
          }
          return (...[run, config]: Parameters<AppDatabase['transaction']>) =>
            target.transaction((tx) => {
              spies.push(vi.spyOn(tx, 'select'));
              return run(tx);
            }, config);
        },
      });
      const at = home();
      const caller = { ...(await callerWith(at.user)), db: counting };
      await executeCommand(
        caller,
        saveExpectedReceiptCommand(optionsFor(at, directory)),
        receiptBody(lines.map((id) => receiptLine(id, '1'))),
      );
      return spies.reduce((total, spy) => total + spy.mock.calls.length, 0);
    };
    const one = await selects([lineIds[0] ?? '']);
    const three = await selects(lineIds);
    expect(three).toBe(one);
    await saveReceipt(lineIds[1] ?? '', '100');
    await expect(
      executeCommand(
        await callerWith(home().user),
        saveExpectedReceiptCommand(optionsFor(home(), directory)),
        receiptBody([receiptLine(lineIds[0] ?? '', '1'), receiptLine(lineIds[1] ?? '', '10')]),
      ),
    ).rejects.toMatchObject({
      refusalCode: declaredBeyond.code,
      fields: [{ field: 'lines.1.quantity' }],
    });
  });

  it('PUR-T08f TC7 lets only one of two concurrent saves pass when together they are beyond tolerance', async () => {
    const outcomes = await Promise.allSettled([
      saveReceipt(lineId, '60'),
      saveReceipt(lineId, '50'),
    ]);
    expect(outcomes.filter((outcome) => outcome.status === 'fulfilled')).toHaveLength(1);
    const refused = outcomes.find((outcome) => outcome.status === 'rejected');
    expect(refused).toMatchObject({ reason: { refusalCode: declaredBeyond.code } });
  });

  it('PUR-T08f TC8 answers 422 with the refusal code and the line quantity field', async () => {
    const controller = new PurchasingController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(home(), directory).ports,
      storage: new InMemoryObjectStorage(),
    });
    await controller.saveExpectedReceipt(requestAtHome(), receiptBody([receiptLine(lineId, '60')]));
    const failure = await controller
      .saveExpectedReceipt(requestAtHome(), receiptBody([receiptLine(lineId, '46')]))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WriteError);
    const mapped = httpWriteFailure(failure as WriteError);
    expect(mapped.status).toBe(422);
    expect(mapped.body).toMatchObject({
      code: declaredBeyond.code,
      message: declaredBeyond.message,
      fields: [{ field: 'lines.0.quantity' }],
    });
  });
});
