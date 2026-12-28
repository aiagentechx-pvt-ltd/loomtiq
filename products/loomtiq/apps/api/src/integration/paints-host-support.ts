import type { INestApplication } from '@nestjs/common';
import {
  inventoryReadPaths,
  productionOrderPaths,
  recipePaths,
  type ProductionOrder,
  type RecipePage,
  type ReleaseProductionOrderResult,
  type SaveProductionOrderResult,
  type StockLine,
  type StockPage,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { compareDecimal } from '@loomtiq/decimal';
import { orgScopeResolver } from '@loomtiq/org';
import { withScopedTransaction, type VerifiedAuthContext } from '@loomtiq/tenancy';
import { createTestIssuer, type TestDatabase, type TestIssuer } from '@loomtiq/testing';
import { join } from 'node:path';
import { idOf } from '../demo/seed-issue';
import { seedPaints, type SeedPaintsResult } from '../demo/seed-paints';
import { BULK_ITEM, FINISHED_ITEM, PIECE } from '../demo/seed-paints-data';
import { paintsRoles, paintsUsers } from '../demo/seed-paints-roles';
import { PACKS_ROOT, type Edition } from '../modules/edition';
import { registeredPermissions } from '../permissions';
import { hostUsers, startHostApiOn } from './host-support';
import { hostClient, type HostAnswer } from './inspection-host-support';

const paintsEdition: Edition = {
  industry: { id: 'paints', root: join(PACKS_ROOT, 'industry', 'paints') },
  countries: [],
};

type UserCode = (typeof paintsUsers)[number]['code'];

/** What one person does over the running api, with their own rights. */
interface PersonSteps {
  post<Result>(path: string, body: object): Promise<Result>;
  /** The answer as sent, for a step that is refused. */
  tryPost(path: string, body: object): Promise<HostAnswer>;
  get<Result>(path: string): Promise<Result>;
}

/** The seeded demo plant, with its people signed in. */
export interface Plant {
  readonly seeded: SeedPaintsResult;
  /** Reads as the owner what no route gives. */
  readonly readDatabase: <Found>(read: (tx: AppDatabase) => Promise<Found>) => Promise<Found>;
  readonly as: (userCode: UserCode) => PersonSteps;
  /** One more person, who holds the rights of both demo users. */
  readonly signInWithRightsOf: (first: UserCode, second: UserCode) => Promise<PersonSteps>;
}

export const kilograms = (value: string) => ({ value, unit: 'KGM' });
export const pieces = (value: string) => ({ value, unit: PIECE });
export const itemIdOf = ({ seeded }: Plant, code: string) => idOf(seeded.itemIds, code, 'item');
export const placeIdOf = ({ seeded }: Plant, code: string) =>
  idOf(seeded.locationIds, code, 'location');

export const variantIdOf = ({ seeded }: Plant, code: string) =>
  idOf(seeded.variantIds, code, 'variant');

function keysOf(userCode: UserCode): readonly string[] {
  const roleCode = paintsUsers.find(({ code }) => code === userCode)?.roleCode;
  const role = paintsRoles.find(({ code }) => code === roleCode);
  if (role === undefined) {
    throw new Error(`The demo user ${userCode} has no role.`);
  }
  return role.permissionKeys;
}

function personSteps(
  { attempt, step }: ReturnType<typeof hostClient>,
  { branchId, bearer }: { branchId: string; bearer: string },
): PersonSteps {
  const postOf = (path: string, body: object) => ({
    method: 'POST' as const,
    path,
    bearer,
    body: { commandId: uuidv7(), ...body },
  });
  return {
    post: (path, body) => step({ branchId }, postOf(path, body)),
    tryPost: (path, body) => attempt({ branchId }, postOf(path, body)),
    get: (path) => step({ branchId }, { method: 'GET', path, bearer }),
  };
}

/** Starts the api for the paints edition; each `startPlant` seeds an empty database. */
export function usePaintsPlant(database: TestDatabase) {
  let app: INestApplication;
  let baseUrl: string;
  let issuer: TestIssuer;

  beforeAll(async () => {
    issuer = await createTestIssuer();
    ({ app, baseUrl } = await startHostApiOn({ database, issuer, edition: paintsEdition }));
  });

  beforeEach(async () => {
    await database.reset();
  });

  afterAll(async () => {
    await app.close();
  });

  const client = hostClient(() => baseUrl);
  const { makeOwner, makeUser } = hostUsers(database, () => issuer);

  return async function startPlant(): Promise<Plant> {
    const owner = await makeOwner();
    const resolver = orgScopeResolver(database.app);
    const seeded = await seedPaints({
      db: database.app,
      resolver,
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
      edition: paintsEdition,
    });
    const { branchId } = seeded;
    const signIn = async (code: string, keys: readonly string[]) => {
      const { token } = await makeUser(code, keys, branchId);
      return personSteps(client, { branchId, bearer: await token() });
    };
    const people = new Map<UserCode, PersonSteps>();
    for (const { code } of paintsUsers) {
      people.set(code, await signIn(code, keysOf(code)));
    }
    const as = (userCode: UserCode): PersonSteps => {
      const person = people.get(userCode);
      if (person === undefined) {
        throw new Error(`The demo plant has nobody with the code ${userCode}.`);
      }
      return person;
    };
    const signInWithRightsOf = (first: UserCode, second: UserCode) =>
      signIn('BOTH-1', [...new Set([...keysOf(first), ...keysOf(second)])]);
    const ownerAuth: VerifiedAuthContext = {
      tenantId: owner.tenantId,
      userId: owner.id,
      assignment: { level: 'corporate' },
    };
    const readDatabase: Plant['readDatabase'] = (read) =>
      withScopedTransaction(database.app, ownerAuth, resolver, read);
    return { seeded, readDatabase, as, signInWithRightsOf };
  };
}

export const readOrder = (plant: Plant, orderId: string) =>
  plant
    .as('PLAN-1')
    .get<ProductionOrder>(productionOrderPaths.detail.replace('{orderId}', orderId));

export async function readStock(plant: Plant, itemCode: string): Promise<StockLine[]> {
  const { rows } = await plant.as('OPR-1').get<StockPage>(inventoryReadPaths.stock);
  return rows.filter(({ item }) => item.code === itemCode);
}

/** The recipe of the bulk paint, with its newest published version. */
export async function readBatchRecipe(plant: Plant) {
  const { rows } = await plant.as('PLAN-1').get<RecipePage>(recipePaths.list);
  const recipe = rows.find(({ outputItem }) => outputItem.code === BULK_ITEM);
  if (!recipe?.publishedVersion) {
    throw new Error(`${BULK_ITEM} has no published recipe.`);
  }
  return { recipeId: recipe.recipeId, ...recipe.publishedVersion };
}

/** The planner orders bulk and releases it. `packs` gives the count of each pack size to fill. */
export async function releaseBatch(
  plant: Plant,
  { kilos, packs = {} }: { kilos: string; packs?: Readonly<Record<string, string>> },
): Promise<ReleaseProductionOrderResult> {
  const planner = plant.as('PLAN-1');
  const { recipeVersionId } = await readBatchRecipe(plant);
  const saved = await planner.post<SaveProductionOrderResult>(productionOrderPaths.save, {
    itemId: itemIdOf(plant, BULK_ITEM),
    quantity: kilograms(kilos),
    productionPlaceId: placeIdOf(plant, 'PRD-01'),
    neededBy: plant.seeded.businessDate,
    recipeVersionId,
    packedOutputs: Object.entries(packs).map(([variantCode, count]) => ({
      itemId: itemIdOf(plant, FINISHED_ITEM),
      variantId: variantIdOf(plant, variantCode),
      quantity: pieces(count),
    })),
  });
  return planner.post(productionOrderPaths.release, {
    orderId: saved.orderId,
    expectedVersion: saved.version,
  });
}

/** The order line of a material, as the server reads it now. */
export async function lineOf(plant: Plant, orderId: string, itemCode: string) {
  const { lines } = await readOrder(plant, orderId);
  // An extra line comes after the recipe's line for the same material: take the extra one.
  const line = lines.filter(({ item }) => item.code === itemCode).at(-1);
  if (!line?.lineId) {
    throw new Error(`The order has no released line for ${itemCode}.`);
  }
  return { ...line, lineId: line.lineId };
}

interface MaterialToTake {
  readonly orderId: string;
  readonly itemCode: string;
  readonly kilos: string;
  /** Any lot when left out. */
  readonly lotCode?: string;
}

/** What a dispensing of kilograms sends: the first stock of the material that holds that much. */
export async function dispenseBody(
  plant: Plant,
  { orderId, itemCode, kilos, lotCode }: MaterialToTake,
) {
  const stock = (await readStock(plant, itemCode)).find(
    ({ onHand, lot }) =>
      compareDecimal(onHand.value, kilos) >= 0 && (lotCode === undefined || lot?.code === lotCode),
  );
  if (stock === undefined) {
    throw new Error(`No single stock of ${itemCode} holds ${kilos} kg.`);
  }
  return {
    businessDate: plant.seeded.businessDate,
    orderLineId: (await lineOf(plant, orderId, itemCode)).lineId,
    stockKeyId: stock.stockKeyId,
    quantity: kilograms(kilos),
  };
}
