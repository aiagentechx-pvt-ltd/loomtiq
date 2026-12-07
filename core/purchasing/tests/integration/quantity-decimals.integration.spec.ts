import { eq } from 'drizzle-orm';
import { PermissionCatalogue } from '@loomtiq/auth';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { InMemoryObjectStorage } from '@loomtiq/files';
import { executeCommand, WriteError } from '@loomtiq/write';
import { PurchasingController } from '../../api/purchasing.controller';
import type { PurchasingRequest } from '../../api/request';
import { httpWriteFailure } from '../../api/write-error.filter';
import {
  confirmPurchaseOrderCommand,
  permissions,
  saveExpectedReceiptCommand,
  savePurchaseOrderCommand,
} from '../../index';
import {
  expectedReceipt,
  expectedReceiptLine,
  purchaseOrder,
  purchaseOrderLine,
} from '../../infra/schema';
import {
  ALL_KEYS,
  callerWith,
  createSeries,
  database,
  Directory,
  home,
  leftBehind,
  optionsFor,
  orderBody,
  orderLineOf,
  readAs,
  UnitList,
} from './command-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const requestAtHome = (): PurchasingRequest => {
  const { user, branch } = home();
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branch.id,
    },
  };
};

const directory = new Directory();
const supplierId = directory.add('SUP-1');
const itemId = directory.add('ITEM-1');

const receiptLine = (purchaseOrderLineId: string, value: string, unit: string) => ({
  purchaseOrderLineId,
  quantity: { value, unit },
  supplierLotCode: null,
  units: [],
});

function receiptBody(lines: object[]) {
  return {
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
  };
}

/** A confirmed order of 100 H87, 100 MTR and 100 H87, and the ids of its lines in order. */
async function confirmedOrder(units: UnitList): Promise<string[]> {
  const at = home();
  const caller = await callerWith(at.user);
  const options = optionsFor(at, directory, { units });
  const lines = [
    orderLineOf(itemId, '100', 'H87'),
    orderLineOf(itemId, '100', 'MTR'),
    orderLineOf(itemId, '100', 'H87'),
  ];
  const saved = await executeCommand(
    caller,
    savePurchaseOrderCommand(options),
    orderBody({ supplierId, itemId }, { lines }),
  );
  await executeCommand(caller, confirmPurchaseOrderCommand(options), {
    commandId: uuidv7(),
    purchaseOrderId: saved.data.purchaseOrderId,
    expectedVersion: 1,
  });
  const stored = await readAs(at.user, (tx) =>
    tx
      .select()
      .from(purchaseOrderLine)
      .where(eq(purchaseOrderLine.purchaseOrderId, saved.data.purchaseOrderId)),
  );
  return stored.sort((a, b) => a.lineNumber - b.lineNumber).map((line) => line.id);
}

const rowCounts = () =>
  readAs(home().user, async (tx) => ({
    receipts: (await tx.select().from(expectedReceipt)).length,
    receiptLines: (await tx.select().from(expectedReceiptLine)).length,
    orders: (await tx.select().from(purchaseOrder)).length,
  }));

describe('saving refuses a quantity with more decimals than its unit allows', () => {
  let units: UnitList;
  let lineIds: string[];

  beforeEach(async () => {
    await database.reset();
    await createSeries(home());
    units = new UnitList();
    lineIds = await confirmedOrder(units);
  });

  const controllerAt = () =>
    new PurchasingController({
      db: database.app,
      catalogue,
      resolver: database.resolver,
      ports: optionsFor(home(), directory, { units }).ports,
      storage: new InMemoryObjectStorage(),
    });

  async function saveReceipt(lines: object[], unitList = units) {
    const at = home();
    return executeCommand(
      await callerWith(at.user),
      saveExpectedReceiptCommand(optionsFor(at, directory, { units: unitList })),
      receiptBody(lines),
    );
  }

  it('PUR-T08b TC1 refuses 12.5 H87 on the line and stores nothing', async () => {
    const before = await rowCounts();
    await expect(saveReceipt([receiptLine(lineIds[0] ?? '', '12.5', 'H87')])).rejects.toMatchObject(
      {
        code: 'WRITE-001',
        refusalCode: purchasingCommandErrors.tooManyDecimals.code,
        fields: [
          {
            field: 'lines.0.quantity',
            message: `${purchasingCommandErrors.tooManyDecimals.message} (12.5 H87, at most 0 decimals)`,
          },
        ],
      },
    );
    expect(await rowCounts()).toEqual(before);
  });

  it('PUR-T08b TC2 accepts trailing zeros, whole numbers and six decimals of a metre', async () => {
    const saved = await saveReceipt([
      receiptLine(lineIds[0] ?? '', '12.000', 'H87'),
      receiptLine(lineIds[1] ?? '', '0.123456', 'MTR'),
      receiptLine(lineIds[2] ?? '', '120', 'H87'),
    ]);
    const stored = await readAs(home().user, (tx) =>
      tx
        .select()
        .from(expectedReceiptLine)
        .where(eq(expectedReceiptLine.expectedReceiptId, saved.data.expectedReceiptId)),
    );
    expect(stored.map((line) => line.quantityValue).sort()).toEqual([
      '0.123456',
      '12.000000',
      '120.000000',
    ]);
  });

  it('PUR-T08b TC3 names every too-precise line and reads the unit list once', async () => {
    units.calls = 0;
    await expect(
      saveReceipt([
        receiptLine(lineIds[0] ?? '', '1.5', 'H87'),
        receiptLine(lineIds[1] ?? '', '1.5', 'MTR'),
        receiptLine(lineIds[2] ?? '', '2.25', 'H87'),
      ]),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.tooManyDecimals.code,
      fields: [{ field: 'lines.0.quantity' }, { field: 'lines.2.quantity' }],
    });
    expect(units.calls).toBe(1);
  });

  it('PUR-T08b TC4 refuses 2.5 H87 on a purchase order line', async () => {
    const at = home();
    const before = await rowCounts();
    await expect(
      executeCommand(
        await callerWith(at.user),
        savePurchaseOrderCommand(optionsFor(at, directory, { units })),
        orderBody({ supplierId, itemId }, { lines: [orderLineOf(itemId, '2.5', 'H87')] }),
      ),
    ).rejects.toMatchObject({
      refusalCode: purchasingCommandErrors.tooManyDecimals.code,
      fields: [
        {
          field: 'lines.0.orderedQuantity',
          message: `${purchasingCommandErrors.tooManyDecimals.message} (2.5 H87, at most 0 decimals)`,
        },
      ],
    });
    expect(await rowCounts()).toEqual(before);
  });

  it('PUR-T08b TC5 refuses a unit that is not in the list or is retired, naming it', async () => {
    units.add('OLD', 6, false);
    const before = await rowCounts();
    for (const unit of ['BOX', 'OLD']) {
      await expect(saveReceipt([receiptLine(lineIds[0] ?? '', '1', unit)])).rejects.toMatchObject({
        refusalCode: purchasingCommandErrors.unitUnknown.code,
        fields: [
          {
            field: 'lines.0.quantity',
            message: `${purchasingCommandErrors.unitUnknown.message} (${unit})`,
          },
        ],
      });
    }
    expect(await rowCounts()).toEqual(before);
  });

  it('PUR-T08b TC6 fails the save when the unit list cannot be read and keeps no receipt', async () => {
    const at = home();
    const unreadable = new UnitList();
    unreadable.lookup = () => Promise.reject(new Error('the unit list is down'));
    const before = await rowCounts();
    const kept = await leftBehind(at.user);
    const body = receiptBody([receiptLine(lineIds[0] ?? '', '1', 'H87')]);
    const caller = await callerWith(at.user);
    await expect(
      executeCommand(
        caller,
        saveExpectedReceiptCommand(optionsFor(at, directory, { units: unreadable })),
        body,
      ),
    ).rejects.toThrow('the unit list is down');
    expect(await rowCounts()).toEqual(before);
    expect((await leftBehind(at.user)).receipts).toBe(kept.receipts);
    const retried = await executeCommand(
      caller,
      saveExpectedReceiptCommand(optionsFor(at, directory, { units })),
      body,
    );
    expect(retried.data.version).toBe(1);
  });

  it('PUR-T08b TC7 answers 422 with the refusal code, the contract message and the field', async () => {
    const failure = await controllerAt()
      .saveExpectedReceipt(
        requestAtHome(),
        receiptBody([receiptLine(lineIds[0] ?? '', '12.5', 'H87')]),
      )
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WriteError);
    const mapped = httpWriteFailure(failure as WriteError);
    expect(mapped.status).toBe(422);
    expect(mapped.body).toMatchObject({
      code: purchasingCommandErrors.tooManyDecimals.code,
      message: purchasingCommandErrors.tooManyDecimals.message,
      fields: [{ field: 'lines.0.quantity' }],
    });
  });

  it('PUR-T08b TC7 gives supplier_inactive and unit_not_allowed their codes', async () => {
    const inactiveSupplier = directory.add('SUP-OFF', false);
    const controller = controllerAt();
    const attempts = [
      receiptBody([receiptLine(lineIds[0] ?? '', '1', 'MTR')]),
      { ...receiptBody([receiptLine(lineIds[0] ?? '', '1', 'H87')]), supplierId: inactiveSupplier },
    ];
    const codes: string[] = [];
    for (const body of attempts) {
      const failure = await controller
        .saveExpectedReceipt(requestAtHome(), body)
        .catch((error: unknown) => error);
      codes.push(httpWriteFailure(failure as WriteError).body.code);
    }
    expect(codes).toEqual([
      purchasingCommandErrors.unitNotAllowed.code,
      purchasingCommandErrors.supplierInactive.code,
    ]);
  });
});
