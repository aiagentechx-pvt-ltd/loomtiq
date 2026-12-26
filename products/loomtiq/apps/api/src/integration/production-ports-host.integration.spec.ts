import 'reflect-metadata';
import {
  inventoryCommandErrors,
  inventoryMovementPaths,
  productionFloorPaths,
  type DispenseResult,
  type ReturnLeftoverResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { useTestDatabase } from '@loomtiq/testing';
import { hostUsers } from './host-support';
import { locationIdOf, useInspectionHost } from './inspection-host-support';
import { dispenseBody, pieces, productionSteps, today } from './production-host-support';

const database = useTestDatabase();

describe('#1517 production over inventory, through the host', () => {
  // With one connection, a command that needs a second one inside its transaction always fails.
  const host = useInspectionHost(database, { poolMax: 1 });
  const { attempt } = host;
  const {
    startProductionShift,
    ownerOfAnotherTenant,
    post,
    readOrder,
    orderLineIdOf,
    readRequest,
    movementsOf,
    stockAt,
    stockKeyAt,
    releaseOrder,
    holdInTheStore,
    issueFromTheStore,
  } = productionSteps(database, host);

  it('#1517 TC1 raises the request of a released order, and starts the order when the store issues for it', async () => {
    const shift = await startProductionShift();
    const { orderId, number, materialRequestId } = await releaseOrder(shift);

    expect(await readRequest(shift, materialRequestId)).toMatchObject({
      forDocument: { type: 'production_order', code: number },
      toLocation: { code: 'PRD-01' },
      lines: [{ item: { code: 'BTN-SHELL-01' }, requested: pieces('100') }],
    });
    expect((await readOrder(shift, orderId)).status).toBe('released');

    await issueFromTheStore(shift, materialRequestId);

    expect((await readOrder(shift, orderId)).status).toBe('in_progress');
    expect((await stockAt(shift, 'PRD-01'))?.onHand).toEqual(pieces('100'));
  });

  it('#1517 TC2 issues stock of the store and consumes it at the line when it is dispensed', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await stockKeyAt(shift, 'STO-A1');

    const dispensed = await post<DispenseResult>(
      shift,
      productionFloorPaths.dispense,
      dispenseBody(shift, { orderLineId, stockKeyId }),
    );

    expect(await movementsOf(shift, dispensed.movementIds)).toMatchObject([
      { movementType: 'issue_production', sourceDocument: { id: orderId } },
      { movementType: 'production', sourceDocument: { id: orderId } },
    ]);
    expect(dispensed).toMatchObject({ status: 'in_progress', dispensed: pieces('40') });
    expect((await stockAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('560'));
    expect(await stockAt(shift, 'PRD-01')).toBeUndefined();
  });

  it('#1517 TC2 takes what the store holds for the request first', async () => {
    const shift = await startProductionShift();
    const { orderId, materialRequestId } = await releaseOrder(shift);
    await holdInTheStore(shift, materialRequestId);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await stockKeyAt(shift, 'STO-A1');

    await post(
      shift,
      productionFloorPaths.dispense,
      dispenseBody(shift, { orderLineId, stockKeyId }),
    );

    expect(await readRequest(shift, materialRequestId)).toMatchObject({
      lines: [{ requested: pieces('100'), open: pieces('60') }],
    });
    expect((await stockAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('560'));
  });

  it('#1517 TC2 refuses a part of a piece and moves nothing', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await stockKeyAt(shift, 'STO-A1');

    const refused = await attempt(shift, {
      method: 'POST',
      path: productionFloorPaths.dispense,
      bearer: shift.owner,
      body: { ...dispenseBody(shift, { orderLineId, stockKeyId }), quantity: pieces('2.5') },
    });

    expect(refused).toMatchObject({
      status: 400,
      body: { fields: [{ message: expect.stringContaining('2.5 H87, at most 0 decimals') }] },
    });
    expect((await stockAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('600'));
  });

  it("#1517 TC2 answers with inventory's own code when the store has too little, and moves nothing", async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift, { madePieces: '100' });
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await stockKeyAt(shift, 'STO-A1');

    const refused = await attempt(shift, {
      method: 'POST',
      path: productionFloorPaths.dispense,
      bearer: shift.owner,
      body: { ...dispenseBody(shift, { orderLineId, stockKeyId }), quantity: pieces('700') },
    });

    const { code, message } = inventoryCommandErrors.insufficientStock;
    expect(refused).toMatchObject({ status: 422, body: { code, message } });
    expect((await stockAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('600'));
  });

  it("#1517 TC2 refuses a person who may dispense but not post inventory's movements, and moves nothing", async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await stockKeyAt(shift, 'STO-A1');
    const { makeUser } = hostUsers(database, host.issuer);
    const dispenser = await makeUser('DISP-1', ['production.dispensing.save'], shift.branchId);

    const refused = await attempt(shift, {
      method: 'POST',
      path: productionFloorPaths.dispense,
      bearer: await dispenser.token(),
      body: dispenseBody(shift, { orderLineId, stockKeyId }),
    });

    expect(refused.status).toBe(403);
    expect((await stockAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('600'));
  });

  it('#1517 TC3 takes a leftover back to the store with a movement that names the order', async () => {
    const shift = await startProductionShift();
    const { orderId, number, materialRequestId } = await releaseOrder(shift);
    await issueFromTheStore(shift, materialRequestId);
    const orderLineId = await orderLineIdOf(shift, orderId);

    const returned = await post<ReturnLeftoverResult>(shift, productionFloorPaths.returnLeftover, {
      ...today(shift),
      orderId,
      orderLineId,
      from: { kind: 'stock', stockKeyId: await stockKeyAt(shift, 'PRD-01') },
      quantity: pieces('30'),
      toLocationId: locationIdOf(shift, 'STO-A1'),
    });

    expect(await movementsOf(shift, returned.movementIds)).toMatchObject([
      {
        movementType: 'return_production',
        sourceDocument: { type: 'production_order', id: orderId, code: number },
      },
    ]);
    expect((await stockAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('530'));
  });

  it("#1517 TC4 still refuses an order as the source of a movement on inventory's own route", async () => {
    const shift = await startProductionShift();
    const { orderId, number } = await releaseOrder(shift);

    const refused = await attempt(shift, {
      method: 'POST',
      path: inventoryMovementPaths.issueToProduction,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        ...today(shift),
        sourceDocument: { type: 'production_order', id: orderId, code: number },
        lines: [
          {
            stockKeyId: await stockKeyAt(shift, 'STO-A1'),
            quantity: pieces('1'),
            toLocationId: locationIdOf(shift, 'PRD-01'),
          },
        ],
      },
    });

    expect(refused.status).toBe(400);
    expect(refused.body.fields?.[0]?.field).toMatch(/^sourceDocument/);
  });

  it('#1517 TC6 does not let another tenant dispense for an order or return its stock', async () => {
    const shift = await startProductionShift();
    const { orderId, materialRequestId } = await releaseOrder(shift);
    await issueFromTheStore(shift, materialRequestId);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await stockKeyAt(shift, 'PRD-01');
    const stranger = await ownerOfAnotherTenant();

    const answers = [];
    for (const { path, body } of [
      {
        path: productionFloorPaths.dispense,
        body: dispenseBody(shift, { orderLineId, stockKeyId }),
      },
      {
        path: productionFloorPaths.returnLeftover,
        body: {
          commandId: uuidv7(),
          ...today(shift),
          orderId,
          orderLineId,
          from: { kind: 'stock', stockKeyId },
          quantity: pieces('30'),
          toLocationId: locationIdOf(shift, 'STO-A1'),
        },
      },
    ]) {
      answers.push(await attempt(stranger, { method: 'POST', path, bearer: stranger.token, body }));
    }

    expect(answers).toMatchObject([
      { body: { code: 'order_line_not_found' } },
      { body: { code: 'order_not_found' } },
    ]);
    expect((await stockAt(shift, 'PRD-01'))?.onHand).toEqual(pieces('100'));
  });
});
