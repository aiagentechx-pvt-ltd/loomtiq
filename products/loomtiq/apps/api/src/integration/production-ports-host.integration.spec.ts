import 'reflect-metadata';
import {
  allocationPaths,
  inventoryCommandErrors,
  inventoryMovementPaths,
  inventoryReadPaths,
  materialRequestPaths,
  movementReadPaths,
  productionFloorPaths,
  productionOrderPaths,
  recipePaths,
  type AllocateResult,
  type DispenseResult,
  type MaterialRequest,
  type MovementView,
  type ProductionOrder,
  type ReleaseProductionOrderResult,
  type ReturnLeftoverResult,
  type SaveProductionOrderResult,
  type SaveRecipeVersionResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { companyIdOfBranch, orgScopeResolver } from '@loomtiq/org';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { applyOrgSeed, useTestDatabase } from '@loomtiq/testing';
import { hostUsers } from './host-support';
import { locationIdOf, useInspectionHost, type InspectionShift } from './inspection-host-support';

const database = useTestDatabase();
const PIECE = 'H87';
const pieces = (value: string) => ({ value, unit: PIECE });
const tolerance = { underPercent: '0', overPercent: '0' };

interface StockRow {
  readonly stockKeyId: string;
  readonly item: { readonly code: string };
  readonly location: { readonly code: string };
  readonly onHand: { readonly value: string; readonly unit: string };
}

describe('#1517 production over inventory, through the host', () => {
  const host = useInspectionHost(database);
  const { attempt, step, startShift } = host;

  function itemIdOf(shift: InspectionShift, code: string): string {
    const itemId = shift.seeded.itemIds[code];
    if (itemId === undefined) {
      throw new Error(`Item ${code} is missing.`);
    }
    return itemId;
  }

  const post = <Result>(shift: InspectionShift, path: string, body: object) =>
    step<Result>(shift, {
      method: 'POST',
      path,
      bearer: shift.owner,
      body: { commandId: uuidv7(), ...body },
    });

  const today = (shift: InspectionShift) => ({ businessDate: shift.seeded.businessDate });

  /** The demo makes nothing yet, so its company has no number series for orders. */
  async function startProductionShift(): Promise<InspectionShift> {
    const shift = await startShift();
    const resolver = orgScopeResolver(database.app);
    const { tenantId, userId } = shift.ownerIdentity;
    const auth = { tenantId, userId, assignment: { level: 'corporate' as const } };
    await withScopedTransaction(database.app, auth, resolver, async (tx) => {
      const companyId = await companyIdOfBranch(tx, shift.branchId);
      const series = { documentType: 'production_order', template: 'PO-{seq:5}' };
      await saveSeries(tx, { tenantId, actorId: userId, companyId, ...series });
    });
    return shift;
  }

  /** Ten buttons for each shirt. One person writes the recipe and another publishes it. */
  async function publishRecipe(shift: InspectionShift): Promise<string> {
    const made = itemIdOf(shift, 'TEE-CREW-01');
    const draft = await post<SaveRecipeVersionResult>(shift, recipePaths.saveVersion, {
      recipe: { kind: 'new', outputItemId: made },
      basis: 'by_quantity',
      baseBatch: pieces('1'),
      lines: [{ itemId: itemIdOf(shift, 'BTN-SHELL-01'), quantity: pieces('10'), tolerance }],
      outputs: [
        { role: 'main', itemId: made, expected: { kind: 'quantity', quantity: pieces('1') } },
      ],
    });
    await step(shift, {
      method: 'POST',
      path: recipePaths.publishVersion,
      bearer: shift.approver,
      body: {
        commandId: uuidv7(),
        recipeVersionId: draft.recipeVersionId,
        expectedVersion: draft.version,
      },
    });
    return draft.recipeVersionId;
  }

  /** A released order, of 10 shirts unless the test says another number. It asks the store for 10 buttons a shirt. */
  async function releaseOrder(shift: InspectionShift, shirts = '10') {
    const recipeVersionId = await publishRecipe(shift);
    const saved = await post<SaveProductionOrderResult>(shift, productionOrderPaths.save, {
      itemId: itemIdOf(shift, 'TEE-CREW-01'),
      quantity: pieces(shirts),
      productionPlaceId: locationIdOf(shift, 'PRD-01'),
      neededBy: shift.seeded.businessDate,
      recipeVersionId,
    });
    const released = await post<ReleaseProductionOrderResult>(shift, productionOrderPaths.release, {
      orderId: saved.orderId,
      expectedVersion: saved.version,
    });
    if (released.materialRequestId === null) {
      throw new Error('The release raised no material request.');
    }
    return { ...released, materialRequestId: released.materialRequestId };
  }

  async function orderLineIdOf(shift: InspectionShift, orderId: string): Promise<string> {
    const { number, lines } = await readOrder(shift, orderId);
    const lineId = lines[0]?.lineId;
    if (!lineId) {
      throw new Error(`Order ${number} has no line.`);
    }
    return lineId;
  }

  const readOrder = (shift: InspectionShift, orderId: string) =>
    step<ProductionOrder>(shift, {
      method: 'GET',
      path: productionOrderPaths.detail.replace('{orderId}', orderId),
      bearer: shift.owner,
    });

  const readRequest = (shift: InspectionShift, materialRequestId: string) =>
    step<MaterialRequest>(shift, {
      method: 'GET',
      path: materialRequestPaths.request.replace('{materialRequestId}', materialRequestId),
      bearer: shift.owner,
    });

  const readMovement = (shift: InspectionShift, movementId: string) =>
    step<MovementView>(shift, {
      method: 'GET',
      path: movementReadPaths.movement.replace('{movementId}', movementId),
      bearer: shift.owner,
    });

  async function buttonsAt(shift: InspectionShift, place: string): Promise<StockRow | undefined> {
    const { rows } = await step<{ rows: StockRow[] }>(shift, {
      method: 'GET',
      path: inventoryReadPaths.stock,
      bearer: shift.owner,
    });
    return rows.find((row) => row.item.code === 'BTN-SHELL-01' && row.location.code === place);
  }

  async function buttonKeyAt(shift: InspectionShift, place: string): Promise<string> {
    const stock = await buttonsAt(shift, place);
    if (stock === undefined) {
      throw new Error(`There are no buttons at ${place}.`);
    }
    return stock.stockKeyId;
  }

  /** Keeps stock of the store for the request, on inventory's own route. */
  async function holdInTheStore(shift: InspectionShift, materialRequestId: string) {
    const { lines } = await readRequest(shift, materialRequestId);
    return post<AllocateResult>(shift, allocationPaths.allocate, {
      ...today(shift),
      requestLineIds: lines.map(({ lineId }) => lineId),
    });
  }

  /** The store holds stock for the request and issues it, both on inventory's own routes. */
  async function issueFromTheStore(shift: InspectionShift, materialRequestId: string) {
    const held = await holdInTheStore(shift, materialRequestId);
    await post(shift, allocationPaths.issue, {
      ...today(shift),
      materialRequestId,
      lines: held.lines.flatMap(({ taken }) =>
        taken.map(({ reservationId, quantity }) => ({ reservationId, quantity })),
      ),
    });
  }

  const dispenseBody = (
    shift: InspectionShift,
    from: { orderLineId: string; stockKeyId: string },
  ) => ({ commandId: uuidv7(), ...today(shift), ...from, quantity: pieces('40') });

  const movementsOf = (shift: InspectionShift, movementIds: readonly string[]) =>
    Promise.all(movementIds.map((movementId) => readMovement(shift, movementId)));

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
    expect((await buttonsAt(shift, 'PRD-01'))?.onHand).toEqual(pieces('100'));
  });

  it('#1517 TC2 issues stock of the store and consumes it at the line when it is dispensed', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await buttonKeyAt(shift, 'STO-A1');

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
    expect((await buttonsAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('560'));
    expect(await buttonsAt(shift, 'PRD-01')).toBeUndefined();
  });

  it('#1517 TC2 takes what the store holds for the request first', async () => {
    const shift = await startProductionShift();
    const { orderId, materialRequestId } = await releaseOrder(shift);
    await holdInTheStore(shift, materialRequestId);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await buttonKeyAt(shift, 'STO-A1');

    await post(
      shift,
      productionFloorPaths.dispense,
      dispenseBody(shift, { orderLineId, stockKeyId }),
    );

    expect(await readRequest(shift, materialRequestId)).toMatchObject({
      lines: [{ requested: pieces('100'), open: pieces('60') }],
    });
    expect((await buttonsAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('560'));
  });

  it('#1517 TC2 refuses a part of a piece and moves nothing', async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await buttonKeyAt(shift, 'STO-A1');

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
    expect((await buttonsAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('600'));
  });

  it("#1517 TC2 answers with inventory's own code when the store has too little, and moves nothing", async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift, '100');
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await buttonKeyAt(shift, 'STO-A1');

    const refused = await attempt(shift, {
      method: 'POST',
      path: productionFloorPaths.dispense,
      bearer: shift.owner,
      body: { ...dispenseBody(shift, { orderLineId, stockKeyId }), quantity: pieces('700') },
    });

    const { code, message } = inventoryCommandErrors.insufficientStock;
    expect(refused).toMatchObject({ status: 422, body: { code, message } });
    expect((await buttonsAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('600'));
  });

  it("#1517 TC2 refuses a person who may dispense but not post inventory's movements, and moves nothing", async () => {
    const shift = await startProductionShift();
    const { orderId } = await releaseOrder(shift);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await buttonKeyAt(shift, 'STO-A1');
    const { makeUser } = hostUsers(database, host.issuer);
    const dispenser = await makeUser('DISP-1', ['production.dispensing.save'], shift.branchId);

    const refused = await attempt(shift, {
      method: 'POST',
      path: productionFloorPaths.dispense,
      bearer: await dispenser.token(),
      body: dispenseBody(shift, { orderLineId, stockKeyId }),
    });

    expect(refused.status).toBe(403);
    expect((await buttonsAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('600'));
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
      from: { kind: 'stock', stockKeyId: await buttonKeyAt(shift, 'PRD-01') },
      quantity: pieces('30'),
      toLocationId: locationIdOf(shift, 'STO-A1'),
    });

    expect(await movementsOf(shift, returned.movementIds)).toMatchObject([
      {
        movementType: 'return_production',
        sourceDocument: { type: 'production_order', id: orderId, code: number },
      },
    ]);
    expect((await buttonsAt(shift, 'STO-A1'))?.onHand).toEqual(pieces('530'));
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
            stockKeyId: await buttonKeyAt(shift, 'STO-A1'),
            quantity: pieces('1'),
            toLocationId: locationIdOf(shift, 'PRD-01'),
          },
        ],
      },
    });

    expect(refused.status).toBe(400);
    expect(refused.body.fields?.[0]?.field).toMatch(/^sourceDocument/);
  });

  it('#1517 TC5 names the port that is not wired yet', async () => {
    const shift = await startProductionShift();
    const { orderId, version } = await releaseOrder(shift);

    const refused = await attempt(shift, {
      method: 'POST',
      path: productionOrderPaths.cancel,
      bearer: shift.owner,
      body: {
        commandId: uuidv7(),
        orderId,
        expectedVersion: version,
        reasonCode: 'no_longer_needed',
      },
    });

    expect(refused.body).toMatchObject({ code: 'port_not_wired' });
    expect(JSON.stringify(refused.body)).toContain('cancelMaterialRequest');
  });

  it('#1517 TC6 does not let another tenant dispense for an order or return its stock', async () => {
    const shift = await startProductionShift();
    const { orderId, materialRequestId } = await releaseOrder(shift);
    await issueFromTheStore(shift, materialRequestId);
    const orderLineId = await orderLineIdOf(shift, orderId);
    const stockKeyId = await buttonKeyAt(shift, 'PRD-01');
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
    expect((await buttonsAt(shift, 'PRD-01'))?.onHand).toEqual(pieces('100'));
  });

  async function ownerOfAnotherTenant(): Promise<{ branchId: string; token: string }> {
    const other = database.fixture.tenants[1];
    const branchId = other?.branches[0]?.id;
    if (other === undefined || branchId === undefined) {
      throw new Error('The fixture needs a second tenant with a branch.');
    }
    await applyOrgSeed(database.adminUrl, database.fixture);
    const { makeOwner } = hostUsers(database, host.issuer);
    const owner = await makeOwner(other);
    const token = await host
      .issuer()
      .issueAccessToken({ id: owner.id, tenantId: owner.tenantId, loginId: 'OTHER-OWN' });
    return { branchId, token };
  }
});
