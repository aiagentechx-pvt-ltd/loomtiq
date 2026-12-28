import {
  allocationPaths,
  inventoryReadPaths,
  materialRequestPaths,
  movementReadPaths,
  productionOrderPaths,
  recipePaths,
  type AllocateResult,
  type MaterialRequest,
  type MovementView,
  type ProductionOrder,
  type ReleaseProductionOrderResult,
  type SaveProductionOrderResult,
  type SaveRecipeVersionResult,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { saveSeries } from '@loomtiq/numbering';
import { companyIdOfBranch, orgScopeResolver } from '@loomtiq/org';
import { withScopedTransaction } from '@loomtiq/tenancy';
import { applyOrgSeed, type TestDatabase } from '@loomtiq/testing';
import { hostUsers } from './host-support';
import {
  locationIdOf,
  type InspectionShift,
  type useInspectionHost,
} from './inspection-host-support';

type ProductionHost = ReturnType<typeof useInspectionHost>;

export const MATERIAL_CODE = 'BTN-SHELL-01';
export const SHIRT_CODE = 'TEE-CREW-01';
const PIECE = 'H87';
export const pieces = (value: string) => ({ value, unit: PIECE });
const tolerance = { underPercent: '0', overPercent: '0' };

interface StockRow {
  readonly stockKeyId: string;
  readonly item: { readonly code: string };
  readonly location: { readonly code: string };
  readonly onHand: { readonly value: string; readonly unit: string };
}

export function itemIdOf(shift: InspectionShift, code: string): string {
  const itemId = shift.seeded.itemIds[code];
  if (itemId === undefined) {
    throw new Error(`Item ${code} is missing.`);
  }
  return itemId;
}

export const today = (shift: InspectionShift) => ({ businessDate: shift.seeded.businessDate });

/** Takes 40 buttons for a line of the order. */
export const dispenseBody = (
  shift: InspectionShift,
  { orderLineId, stockKeyId }: { orderLineId: string; stockKeyId: string },
) => ({ commandId: uuidv7(), ...today(shift), orderLineId, stockKeyId, quantity: pieces('40') });

/** Commands and reads as the owner, who holds every right. */
function ownerSteps({ step }: ProductionHost) {
  const post = <Result>(shift: InspectionShift, path: string, body: object) =>
    step<Result>(shift, {
      method: 'POST',
      path,
      bearer: shift.owner,
      body: { commandId: uuidv7(), ...body },
    });
  const get = <Result>(shift: InspectionShift, path: string) =>
    step<Result>(shift, { method: 'GET', path, bearer: shift.owner });
  return { post, get };
}

function readSteps(host: ProductionHost) {
  const { get } = ownerSteps(host);

  const readOrder = (shift: InspectionShift, orderId: string) =>
    get<ProductionOrder>(shift, productionOrderPaths.detail.replace('{orderId}', orderId));

  /** The id of the first line of the order. */
  async function orderLineIdOf(shift: InspectionShift, orderId: string): Promise<string> {
    const { number, lines } = await readOrder(shift, orderId);
    const lineId = lines[0]?.lineId;
    if (!lineId) {
      throw new Error(`Order ${number} has no line.`);
    }
    return lineId;
  }

  const readRequest = (shift: InspectionShift, materialRequestId: string) =>
    get<MaterialRequest>(
      shift,
      materialRequestPaths.request.replace('{materialRequestId}', materialRequestId),
    );

  const movementsOf = (shift: InspectionShift, movementIds: readonly string[]) =>
    Promise.all(
      movementIds.map((movementId) =>
        get<MovementView>(shift, movementReadPaths.movement.replace('{movementId}', movementId)),
      ),
    );

  async function stockAt(shift: InspectionShift, placeCode: string, itemCode = MATERIAL_CODE) {
    const { rows } = await get<{ rows: StockRow[] }>(shift, inventoryReadPaths.stock);
    return rows.find((row) => row.item.code === itemCode && row.location.code === placeCode);
  }

  async function stockKeyAt(shift: InspectionShift, placeCode: string, itemCode = MATERIAL_CODE) {
    const stock = await stockAt(shift, placeCode, itemCode);
    if (stock === undefined) {
      throw new Error(`There is no ${itemCode} at ${placeCode}.`);
    }
    return stock.stockKeyId;
  }

  return { readOrder, orderLineIdOf, readRequest, movementsOf, stockAt, stockKeyAt };
}

interface PieceRecipe {
  readonly madeItemId: string;
  readonly usedItemCode: string;
  readonly usedPieces: string;
}

interface OrderToRelease {
  readonly madeItemCode?: string;
  readonly madePieces?: string;
  readonly packedOutputs?: readonly object[];
}

function orderSteps(host: ProductionHost) {
  const { post } = ownerSteps(host);

  /** One person writes the recipe of one piece of an item and another publishes it. */
  async function publishRecipe(
    shift: InspectionShift,
    { madeItemId, usedItemCode, usedPieces }: PieceRecipe,
  ): Promise<string> {
    const draft = await post<SaveRecipeVersionResult>(shift, recipePaths.saveVersion, {
      recipe: { kind: 'new', outputItemId: madeItemId },
      basis: 'by_quantity',
      baseBatch: pieces('1'),
      lines: [{ itemId: itemIdOf(shift, usedItemCode), quantity: pieces(usedPieces), tolerance }],
      outputs: [
        { role: 'main', itemId: madeItemId, expected: { kind: 'quantity', quantity: pieces('1') } },
      ],
    });
    const { recipeVersionId, version: expectedVersion } = draft;
    await host.step(shift, {
      method: 'POST',
      path: recipePaths.publishVersion,
      bearer: shift.approver,
      body: { commandId: uuidv7(), recipeVersionId, expectedVersion },
    });
    return recipeVersionId;
  }

  /** A released order, of 10 pieces unless the test says another number. It asks the store for 10 buttons a piece. */
  async function releaseOrder(
    shift: InspectionShift,
    { madeItemCode = SHIRT_CODE, madePieces = '10', packedOutputs = [] }: OrderToRelease = {},
  ) {
    const madeItemId = itemIdOf(shift, madeItemCode);
    const saved = await post<SaveProductionOrderResult>(shift, productionOrderPaths.save, {
      itemId: madeItemId,
      quantity: pieces(madePieces),
      productionPlaceId: locationIdOf(shift, 'PRD-01'),
      neededBy: shift.seeded.businessDate,
      recipeVersionId: await publishRecipe(shift, {
        madeItemId,
        usedItemCode: MATERIAL_CODE,
        usedPieces: '10',
      }),
      packedOutputs,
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

  return { publishRecipe, releaseOrder };
}

function materialSteps(host: ProductionHost) {
  const { post } = ownerSteps(host);
  const { readRequest } = readSteps(host);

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

  return { holdInTheStore, issueFromTheStore };
}

/** The steps of a production order over the running api, on the demo of one tenant. */
export function productionSteps(database: TestDatabase, host: ProductionHost) {
  /** The demo makes nothing yet, so its company has no number series for orders. */
  async function startProductionShift(): Promise<InspectionShift> {
    const shift = await host.startShift();
    const { tenantId, userId } = shift.ownerIdentity;
    const auth = { tenantId, userId, assignment: { level: 'corporate' as const } };
    const resolver = orgScopeResolver(database.app);
    await withScopedTransaction(database.app, auth, resolver, async (tx) => {
      const companyId = await companyIdOfBranch(tx, shift.branchId);
      const series = { documentType: 'production_order', template: 'PO-{seq:5}' };
      await saveSeries(tx, { tenantId, actorId: userId, companyId, ...series });
    });
    return shift;
  }

  /** Someone with every right in another tenant. */
  async function ownerOfAnotherTenant(): Promise<{ branchId: string; token: string }> {
    const other = database.fixture.tenants[1];
    const branchId = other?.branches[0]?.id;
    if (other === undefined || branchId === undefined) {
      throw new Error('The fixture needs a second tenant with a branch.');
    }
    await applyOrgSeed(database.adminUrl, database.fixture);
    const owner = await hostUsers(database, host.issuer).makeOwner(other);
    const token = await host
      .issuer()
      .issueAccessToken({ id: owner.id, tenantId: owner.tenantId, loginId: 'OTHER-OWN' });
    return { branchId, token };
  }

  return {
    startProductionShift,
    ownerOfAnotherTenant,
    ...ownerSteps(host),
    ...readSteps(host),
    ...orderSteps(host),
    ...materialSteps(host),
  };
}
