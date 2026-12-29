import { PermissionCatalogue } from '@loomtiq/auth';
import {
  cancelDispatchResultSchema,
  dispatchErrors,
  dispatchGateOutResultSchema,
  dispatchResultSchema,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { countingDatabase, type SeededUser } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import type { ShippingDeps } from '../../api/deps';
import type { ShippingRequest } from '../../api/request';
import { ShippingController } from '../../api/shipping.controller';
import { httpWriteFailure } from '../../api/write-error.filter';
import { permissions, ShippingRefusal } from '../../index';
import { ALL_KEYS, createSeries, FakeStock, HOST_BUSINESS_DATE } from './create-dispatch-fixture';
import { branchOf, database, home } from './dispatch-fixture';
import { FakeShipping } from './dispatch-gate-out-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

let stock: FakeStock;
let shipping: FakeShipping;
let controller: ShippingController;

beforeEach(async () => {
  await database.reset();
  await createSeries();
  stock = new FakeStock();
  shipping = new FakeShipping(stock);
  controller = controllerWith({});
});

function controllerWith(changed: Partial<ShippingDeps>): ShippingController {
  return new ShippingController({
    db: database.app,
    catalogue,
    resolver: database.resolver,
    ports: shipping.ports(),
    businessDateOf: () => Promise.resolve(HOST_BUSINESS_DATE),
    personNames: (_tx, ids) => Promise.resolve(new Map(ids.map((id) => [id, 'Clerk A']))),
    branchNames: (_tx, ids) => Promise.resolve(new Map(ids.map((id) => [id, 'Riverside plant']))),
    ...changed,
  });
}

function requestOf(user: SeededUser, branchId: string | null): ShippingRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(ALL_KEYS),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId: branchId,
    },
  };
}

const requestAtHome = () => requestOf(home().users.corporate, branchOf(home()));

function createBody(lines: readonly object[], overrides = {}) {
  return {
    commandId: uuidv7(),
    businessDate: HOST_BUSINESS_DATE,
    customerName: 'Customer A',
    customerReference: 'ORD-0001',
    vehicleRef: 'TRK-4471',
    driverName: 'Driver A',
    lines,
    ...overrides,
  };
}

const looseLine = (stockKeyId: string, value = '10') => ({
  kind: 'stock',
  stockKeyId,
  quantity: { value, unit: 'H87' },
});

const gateOutBody = (dispatchId: string) => ({
  commandId: uuidv7(),
  businessDate: HOST_BUSINESS_DATE,
  dispatchId,
});

const cancelBody = (dispatchId: string, expectedVersion: number, reason = 'Wrong customer') => ({
  commandId: uuidv7(),
  businessDate: HOST_BUSINESS_DATE,
  dispatchId,
  expectedVersion,
  reason,
});

async function createdId(lines: readonly object[]): Promise<string> {
  const created = await controller.create(requestAtHome(), createBody(lines));
  return dispatchResultSchema.parse(created.data).dispatchId;
}

async function failureOf(attempt: Promise<unknown>): Promise<WriteError> {
  const failure = await attempt.then(
    () => null,
    (error: unknown) => error,
  );
  if (!(failure instanceof WriteError)) {
    throw new Error(`expected a write error, got ${String(failure)}`);
  }
  return failure;
}

async function expectHttp422(attempt: Promise<unknown>, code: string): Promise<void> {
  const mapped = httpWriteFailure(await failureOf(attempt));
  expect(mapped.status).toBe(422);
  expect(mapped.body).toMatchObject({ code });
}

describe('dispatch routes through the controller', () => {
  it('FGD-T09 TC2 creates, reads, looks up by pass number and pass code, and gates out a dispatch', async () => {
    const created = await controller.create(
      requestAtHome(),
      createBody([looseLine(stock.addKey())]),
    );
    const { dispatchId, number, passNumber, passCode } = dispatchResultSchema.parse(created.data);
    expect([number, passNumber]).toEqual(['DSP-00001', 'GP-00001']);

    const sheet = await controller.sheet(requestAtHome(), dispatchId);
    expect(sheet.data).toMatchObject({ dispatchId, status: 'ready', number });
    const listed = await controller.list(requestAtHome(), {});
    expect(listed.data.rows.map((row) => row.dispatchId)).toEqual([dispatchId]);
    const byNumber = await controller.lookup(requestAtHome(), { code: passNumber });
    const byCode = await controller.lookup(requestAtHome(), { code: passCode });
    expect(byNumber.data.dispatch?.dispatchId).toBe(dispatchId);
    expect(byCode.data.dispatch?.dispatchId).toBe(dispatchId);

    const gone = await controller.gateOut(requestAtHome(), gateOutBody(dispatchId));
    expect(dispatchGateOutResultSchema.parse(gone.data)).toMatchObject({ dispatchId });
    expect(shipping.stockCommands).toHaveLength(1);
    expect((await controller.sheet(requestAtHome(), dispatchId)).data.status).toBe('shipped');
  });

  it('#1341 TC2 asks for the business date before the transaction of create and gate-out, and not for cancel', async () => {
    const counting = countingDatabase(database.appUrl, 1);
    const statementsWhenAsked: number[] = [];
    const counted = controllerWith({
      db: counting.db,
      businessDateOf: () => {
        statementsWhenAsked.push(counting.statements());
        return Promise.resolve(HOST_BUSINESS_DATE);
      },
    });
    const createReady = async () => {
      counting.reset();
      const created = await counted.create(
        requestAtHome(),
        createBody([looseLine(stock.addKey())]),
      );
      return created.data.dispatchId;
    };

    const leaving = await createReady();
    counting.reset();
    await counted.gateOut(requestAtHome(), gateOutBody(leaving));
    const cancelled = await createReady();
    const askedBeforeCancel = statementsWhenAsked.length;
    await counted.cancel(requestAtHome(), cancelBody(cancelled, 1));
    await counting.end();

    expect(statementsWhenAsked).toEqual([0, 0, 0]);
    expect(askedBeforeCancel).toBe(3);
  });

  it('FGD-T09 TC2 answers 404 for a dispatch that is not there, and AUTH-006 with no active branch', async () => {
    await expect(controller.sheet(requestAtHome(), uuidv7())).rejects.toMatchObject({
      status: 404,
    });
    const noBranch = requestOf(home().users.corporate, null);
    await expect(controller.list(noBranch, {})).rejects.toMatchObject({ code: 'AUTH-006' });
    await expect(
      controller.create(noBranch, createBody([looseLine(stock.addKey())])),
    ).rejects.toMatchObject({ code: 'AUTH-006' });
    await expect(controller.gateOut(noBranch, gateOutBody(uuidv7()))).rejects.toMatchObject({
      code: 'AUTH-006',
    });
  });

  it('FGD-T09 TC3 sends stock that is on another dispatch as 422 with its code', async () => {
    const key = stock.addKey({ onHand: '10' });
    await createdId([looseLine(key)]);
    await expectHttp422(
      controller.create(requestAtHome(), createBody([looseLine(key)])),
      dispatchErrors.stockOnOtherDispatches.code,
    );
  });

  it('FGD-T09 TC3 sends an empty unit as 422 unit_not_dispatchable', async () => {
    const unitId = stock.addUnit([]);
    await expectHttp422(
      controller.create(requestAtHome(), createBody([{ kind: 'unit', handlingUnitId: unitId }])),
      dispatchErrors.unitNotDispatchable.code,
    );
  });

  it('FGD-T09 TC3 sends a unit that changed since the dispatch as 422 dispatch_unit_changed', async () => {
    const key = stock.addKey();
    const unitId = stock.addUnit([key]);
    const dispatchId = await createdId([{ kind: 'unit', handlingUnitId: unitId }]);
    shipping.changedContents.set(unitId, []);
    await expectHttp422(
      controller.gateOut(requestAtHome(), gateOutBody(dispatchId)),
      dispatchErrors.dispatchUnitChanged.code,
    );
  });

  it('FGD-T09 TC3 sends stock the owner of stock no longer has as 422 dispatch_stock_gone', async () => {
    const dispatchId = await createdId([looseLine(stock.addKey())]);
    shipping.stockRefusal = new ShippingRefusal(
      dispatchErrors.dispatchStockGone,
      'dispatchId',
      dispatchId,
    );
    await expectHttp422(
      controller.gateOut(requestAtHome(), gateOutBody(dispatchId)),
      dispatchErrors.dispatchStockGone.code,
    );
  });

  it('FGD-T09 TC3 sends a second gate-out with another command id as 422 dispatch_already_shipped', async () => {
    const dispatchId = await createdId([looseLine(stock.addKey())]);
    await controller.gateOut(requestAtHome(), gateOutBody(dispatchId));
    await expectHttp422(
      controller.gateOut(requestAtHome(), gateOutBody(dispatchId)),
      dispatchErrors.dispatchAlreadyShipped.code,
    );
  });

  it('FGD-T09 TC3 returns the stored result for a replay and gives 409 idempotency_conflict for another payload', async () => {
    const body = createBody([looseLine(stock.addKey())]);
    const first = await controller.create(requestAtHome(), body);
    expect(await controller.create(requestAtHome(), body)).toEqual(first);
    const changed = { ...body, customerName: 'Customer B' };
    const mapped = httpWriteFailure(await failureOf(controller.create(requestAtHome(), changed)));
    expect(mapped.status).toBe(409);
    expect(mapped.body).toMatchObject({ code: 'idempotency_conflict' });
  });

  it('FGD-T09 TC4 reads a lookup by code, not as a dispatch id', async () => {
    const found = await controller.lookup(requestAtHome(), { code: 'GP-99999' });
    expect(found.data).toEqual({ dispatch: null });
  });

  it('#2276 TC5 names the ready dispatch of a stock key until it is gated out, and refuses a malformed key', async () => {
    const stockKeyId = stock.addKey();
    const dispatchId = await createdId([looseLine(stockKeyId)]);

    const whileReady = await controller.readyDispatchesOfStock(requestAtHome(), { stockKeyId });
    await controller.gateOut(requestAtHome(), gateOutBody(dispatchId));
    const afterGateOut = await controller.readyDispatchesOfStock(requestAtHome(), { stockKeyId });
    const refused = httpWriteFailure(
      await failureOf(controller.readyDispatchesOfStock(requestAtHome(), { stockKeyId: 'FG-01' })),
    );

    expect(whileReady.data).toEqual({ dispatches: [{ dispatchId, number: 'DSP-00001' }] });
    expect(afterGateOut.data).toEqual({ dispatches: [] });
    expect(refused.body).toMatchObject({ code: 'WRITE-001', fields: [{ field: 'stockKeyId' }] });
  });

  it('#980 TC5 cancels through the cancel route, returns the stored result for a replay, and then refuses the gate pass', async () => {
    const dispatchId = await createdId([looseLine(stock.addKey())]);
    const { version } = (await controller.sheet(requestAtHome(), dispatchId)).data;
    const body = cancelBody(dispatchId, version);

    const cancelled = await controller.cancel(requestAtHome(), body);
    expect(cancelDispatchResultSchema.parse(cancelled.data)).toMatchObject({
      dispatchId,
      version: version + 1,
    });
    expect(await controller.cancel(requestAtHome(), body)).toEqual(cancelled);
    const changed = { ...body, reason: 'Another reason' };
    const mapped = httpWriteFailure(await failureOf(controller.cancel(requestAtHome(), changed)));
    expect(mapped.status).toBe(409);
    expect(mapped.body).toMatchObject({ code: 'idempotency_conflict' });

    expect((await controller.sheet(requestAtHome(), dispatchId)).data.status).toBe('cancelled');
    await expectHttp422(
      controller.gateOut(requestAtHome(), gateOutBody(dispatchId)),
      dispatchErrors.dispatchCancelled.code,
    );
    const noBranch = requestOf(home().users.corporate, null);
    await expect(
      controller.cancel(noBranch, cancelBody(dispatchId, version)),
    ).rejects.toMatchObject({
      code: 'AUTH-006',
    });
  });
});
