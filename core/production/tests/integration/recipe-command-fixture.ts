import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { RecipeController } from '../../api/recipe.controller';
import type { ProductionRequest } from '../../api/request';
import { permissions, type ItemRecord, type ItemVariantRecord } from '../../index';
import { database, home } from './recipe-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);
const ALL_KEYS = permissions.map(permissionKey);

const item = (code: string, change: Partial<ItemRecord> = {}): ItemRecord => ({
  id: uuidv7(),
  code,
  name: `Item ${code}`,
  active: true,
  baseUnit: 'KGM',
  baseDecimals: 3,
  ...change,
});

export const items = {
  made: item('MADE'),
  binder: item('BINDER'),
  filler: item('FILLER'),
  liquid: item('LIQUID', { baseUnit: 'LTR' }),
  retired: item('RETIRED', { active: false }),
};

const variantOf = (itemId: string, change: Partial<ItemVariantRecord> = {}): ItemVariantRecord => ({
  id: uuidv7(),
  itemId,
  code: 'V1',
  label: 'Variant 1',
  active: true,
  ...change,
});

export const variants = {
  ofMade: variantOf(items.made.id),
  retiredOfMade: variantOf(items.made.id, { active: false }),
  ofBinder: variantOf(items.binder.id),
};

function lookupIn<Found extends { id: string }>(records: readonly Found[]) {
  return async (_tx: AppDatabase, ids: readonly string[]) =>
    new Map(records.filter(({ id }) => ids.includes(id)).map((found) => [found.id, found]));
}

export const ports = {
  lookupItems: lookupIn(Object.values(items)),
  lookupVariants: lookupIn(Object.values(variants)),
};

export const recipes = (
  wired: ConstructorParameters<typeof RecipeController>[0]['ports'] = ports,
  db: AppDatabase = database.app,
) => new RecipeController({ db, catalogue, resolver: database.resolver, ports: wired });

export function requestBy(
  user: SeededUser,
  granted: readonly string[] = ALL_KEYS,
): ProductionRequest {
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: new Set(granted),
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    },
  };
}

export const author = () => home().users.corporate;

/** Another person of the same tenant, with the same rights. */
export function colleague(): SeededUser {
  const [found] = home().users.branch;
  if (!found) {
    throw new Error('the fixture needs a second user');
  }
  return found;
}

const tolerance = { underPercent: '1', overPercent: '1' };

/** 60 percent of the binder and 40 percent of the filler, in kilograms. */
export const byPercentage = {
  basis: 'by_percentage',
  batchUnit: 'KGM',
  lines: [
    { itemId: items.binder.id, percentage: '60', tolerance, stage: 'Grind' },
    { itemId: items.filler.id, percentage: '40', tolerance, balance: true },
  ],
  outputs: [{ role: 'main', itemId: items.made.id, expected: { kind: 'share', percent: '98.5' } }],
} as const;

/** 5 kilograms of the binder for a batch of 10. */
export const byQuantity = {
  basis: 'by_quantity',
  baseBatch: { value: '10', unit: 'KGM' },
  lines: [{ itemId: items.binder.id, quantity: { value: '5', unit: 'KGM' }, tolerance }],
  outputs: [
    {
      role: 'main',
      itemId: items.made.id,
      expected: { kind: 'quantity', quantity: { value: '9', unit: 'KGM' } },
    },
  ],
} as const;

const newRecipe = { kind: 'new', outputItemId: items.made.id } as const;

/** Saves by percentage, unless the change states a basis: a body holds the fields of one basis alone. */
export const saveBody = (change: object = {}) => ({
  commandId: uuidv7(),
  recipe: newRecipe,
  ...('basis' in change ? {} : byPercentage),
  ...change,
});

/** The body the filter sends for a refusal. Fails when nothing was refused. */
export async function refusalOf(attempt: Promise<unknown>) {
  try {
    await attempt;
  } catch (error) {
    if (error instanceof WriteError) {
      return error.toBody();
    }
    throw error;
  }
  throw new Error('nothing was refused');
}
