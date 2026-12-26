import type { INestApplication } from '@nestjs/common';
import {
  productionOrderPaths,
  recipePaths,
  type ProductionOrder,
  type RecipePage,
  type ReleaseProductionOrderResult,
  type SaveProductionOrderResult,
} from '@loomtiq/contracts';
import { permissionKey } from '@loomtiq/auth';
import { uuidv7 } from '@loomtiq/db';
import { orgScopeResolver } from '@loomtiq/org';
import { createTestIssuer, type TestDatabase, type TestIssuer } from '@loomtiq/testing';
import { join } from 'node:path';
import { idOf } from '../demo/seed-issue';
import { seedPaints, type SeedPaintsResult } from '../demo/seed-paints';
import { BULK_ITEM } from '../demo/seed-paints-data';
import { paintsRoles, paintsUsers } from '../demo/seed-paints-roles';
import { PACKS_ROOT, type Edition } from '../modules/edition';
import { registeredPermissions } from '../permissions';
import { hostUsers, startHostApiOn } from './host-support';
import { hostClient } from './inspection-host-support';

const paintsEdition: Edition = {
  industry: { id: 'paints', root: join(PACKS_ROOT, 'industry', 'paints') },
  countries: [],
};

type UserCode = (typeof paintsUsers)[number]['code'];

/** What one person does over the running api, with their own rights. */
interface PersonSteps {
  post<Result>(path: string, body: object): Promise<Result>;
  get<Result>(path: string): Promise<Result>;
}

/** The seeded demo plant, with its people signed in. */
export interface Plant {
  readonly seeded: SeedPaintsResult;
  readonly as: (userCode: UserCode) => PersonSteps;
}

export const kilograms = (value: string) => ({ value, unit: 'KGM' });
const itemIdOf = ({ seeded }: Plant, code: string) => idOf(seeded.itemIds, code, 'item');
const placeIdOf = ({ seeded }: Plant, code: string) => idOf(seeded.locationIds, code, 'location');

function keysOf(userCode: UserCode): readonly string[] {
  const roleCode = paintsUsers.find(({ code }) => code === userCode)?.roleCode;
  const role = paintsRoles.find(({ code }) => code === roleCode);
  if (role === undefined) {
    throw new Error(`The demo user ${userCode} has no role.`);
  }
  return role.permissionKeys;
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

  const { step } = hostClient(() => baseUrl);
  const { makeOwner, makeUser } = hostUsers(database, () => issuer);

  const stepsOf = (branchId: string, bearer: string): PersonSteps => {
    const postOf = (path: string, body: object) => ({
      method: 'POST' as const,
      path,
      bearer,
      body: { commandId: uuidv7(), ...body },
    });
    return {
      post: (path, body) => step({ branchId }, postOf(path, body)),
      get: (path) => step({ branchId }, { method: 'GET', path, bearer }),
    };
  };

  return async function startPlant(): Promise<Plant> {
    const owner = await makeOwner();
    const seeded = await seedPaints({
      db: database.app,
      resolver: orgScopeResolver(database.app),
      tenantId: owner.tenantId,
      userId: owner.id,
      granted: new Set(registeredPermissions.map(permissionKey)),
      edition: paintsEdition,
    });
    const { branchId } = seeded;
    const people = new Map<UserCode, PersonSteps>();
    for (const { code } of paintsUsers) {
      const { token } = await makeUser(code, keysOf(code), branchId);
      people.set(code, stepsOf(branchId, await token()));
    }
    const as = (userCode: UserCode): PersonSteps => {
      const person = people.get(userCode);
      if (person === undefined) {
        throw new Error(`The demo plant has nobody with the code ${userCode}.`);
      }
      return person;
    };
    return { seeded, as };
  };
}

export const readOrder = (plant: Plant, orderId: string) =>
  plant
    .as('PLAN-1')
    .get<ProductionOrder>(productionOrderPaths.detail.replace('{orderId}', orderId));

/** The recipe of the bulk paint, with its newest published version. */
export async function readBatchRecipe(plant: Plant) {
  const { rows } = await plant.as('PLAN-1').get<RecipePage>(recipePaths.list);
  const recipe = rows.find(({ outputItem }) => outputItem.code === BULK_ITEM);
  if (!recipe?.publishedVersion) {
    throw new Error(`${BULK_ITEM} has no published recipe.`);
  }
  return { recipeId: recipe.recipeId, ...recipe.publishedVersion };
}

/** The planner orders bulk and releases it. */
export async function releaseBatch(
  plant: Plant,
  { kilos }: { kilos: string },
): Promise<ReleaseProductionOrderResult> {
  const planner = plant.as('PLAN-1');
  const { recipeVersionId } = await readBatchRecipe(plant);
  const saved = await planner.post<SaveProductionOrderResult>(productionOrderPaths.save, {
    itemId: itemIdOf(plant, BULK_ITEM),
    quantity: kilograms(kilos),
    productionPlaceId: placeIdOf(plant, 'PRD-01'),
    neededBy: plant.seeded.businessDate,
    recipeVersionId,
  });
  return planner.post(productionOrderPaths.release, {
    orderId: saved.orderId,
    expectedVersion: saved.version,
  });
}
