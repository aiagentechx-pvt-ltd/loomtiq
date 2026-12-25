import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, defineTenantIsolation, expectPostgres } from '@loomtiq/testing';
import { recipe, recipeLine, recipeOutput, recipeVersion } from '../../infra/schema';
import {
  database,
  home,
  insertLine,
  insertOutput,
  insertRecipe,
  insertVersion,
  type NewLine,
  type NewOutput,
  type NewVersion,
} from './recipe-fixture';

const UNIQUE_VIOLATION = '23505';
const CHECK_VIOLATION = '23514';
const FOREIGN_KEY_VIOLATION = '23503';

// #1489 TC2: two-tenant isolation
defineTenantIsolation({
  name: 'production.recipe',
  schema: 'production',
  table: 'recipe',
  ownership: 'tenant',
  insertOwn: (tx, tenant) => insertRecipe(tx, tenant),
  readById: async (tx, id) => (await tx.select().from(recipe).where(eq(recipe.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(recipe)
        .set({ outputVariantId: uuidv7() })
        .where(eq(recipe.id, id))
        .returning({ id: recipe.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertRecipe(tx, victim);
  },
});

defineTenantIsolation({
  name: 'production.recipe_version',
  schema: 'production',
  table: 'recipe_version',
  ownership: 'tenant',
  insertOwn: (tx, tenant) => insertVersion(tx, tenant),
  readById: async (tx, id) =>
    (await tx.select().from(recipeVersion).where(eq(recipeVersion.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(recipeVersion)
        .set({ status: 'published' })
        .where(eq(recipeVersion.id, id))
        .returning({ id: recipeVersion.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertVersion(tx, victim, { recipeId: uuidv7() });
  },
});

defineTenantIsolation({
  name: 'production.recipe_line',
  schema: 'production',
  table: 'recipe_line',
  ownership: 'tenant',
  insertOwn: async (tx, tenant) =>
    insertLine(tx, tenant, { recipeVersionId: await insertVersion(tx, tenant) }),
  readById: async (tx, id) =>
    (await tx.select().from(recipeLine).where(eq(recipeLine.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(recipeLine)
        .set({ stage: 'Changed' })
        .where(eq(recipeLine.id, id))
        .returning({ id: recipeLine.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertLine(tx, victim, { recipeVersionId: uuidv7() });
  },
});

defineTenantIsolation({
  name: 'production.recipe_output',
  schema: 'production',
  table: 'recipe_output',
  ownership: 'tenant',
  insertOwn: async (tx, tenant) =>
    insertOutput(tx, tenant, { recipeVersionId: await insertVersion(tx, tenant) }),
  readById: async (tx, id) =>
    (await tx.select().from(recipeOutput).where(eq(recipeOutput.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(recipeOutput)
        .set({ expectedPercent: '90' })
        .where(eq(recipeOutput.id, id))
        .returning({ id: recipeOutput.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertOutput(tx, victim, { recipeVersionId: uuidv7() });
  },
});

describe('production recipe tables', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const byQuantity = { basis: 'by_quantity', batchQuantity: '1000' };
  const quantityLine = {
    basis: 'by_quantity',
    percentage: null,
    quantityValue: '12.5',
    quantityUnit: 'KGM',
  };

  const asAuthor = <Result>(run: (tx: AppDatabase) => Promise<Result>) =>
    asUser(database, home().users.corporate, run);

  it('#1489 TC3 keeps a version with its recipe, its output item and its author', async () => {
    const outputItemId = uuidv7();
    const [stored] = await asAuthor(async (tx) => {
      const recipeId = await insertRecipe(tx, home(), { outputItemId });
      const versionId = await insertVersion(tx, home(), { recipeId });
      return tx
        .select()
        .from(recipeVersion)
        .innerJoin(recipe, eq(recipe.id, recipeVersion.recipeId))
        .where(eq(recipeVersion.id, versionId));
    });

    expect(stored?.recipe.outputItemId).toBe(outputItemId);
    expect(stored?.recipe_version).toMatchObject({
      createdBy: home().users.corporate.id,
      createdByName: 'Author A',
    });
  });

  it('#1489 TC3 refuses a second recipe for an item without a variant, and takes one per variant', async () => {
    const outputItemId = uuidv7();
    await asAuthor(async (tx) => {
      await insertRecipe(tx, home(), { outputItemId });
      await insertRecipe(tx, home(), { outputItemId, outputVariantId: uuidv7() });
    });
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asAuthor((tx) => insertRecipe(tx, home(), { outputItemId })),
    );
  });

  it('#1489 TC3 refuses a version number twice on one recipe', async () => {
    const recipeId = await asAuthor((tx) => insertRecipe(tx, home()));
    await asAuthor((tx) => insertVersion(tx, home(), { recipeId }));
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asAuthor((tx) => insertVersion(tx, home(), { recipeId })),
    );
  });

  it('#1489 TC3 refuses a version of a recipe of another tenant', async () => {
    const recipeId = await asAuthor((tx) => insertRecipe(tx, home()));
    const other = database.fixture.tenants[1];
    if (!other) {
      throw new Error('the fixture needs two tenants');
    }
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      asUser(database, other.users.corporate, (tx) => insertVersion(tx, other, { recipeId })),
    );
  });

  it.each(['draft', 'published', 'retired'])(
    '#1489 TC4 takes the status %s on either basis',
    async (status) => {
      await asAuthor(async (tx) => {
        await insertVersion(tx, home(), { status });
        await insertVersion(tx, home(), { status, ...byQuantity });
      });
    },
  );

  it.each<[string, NewVersion]>([
    ['a status that is not draft, published or retired', { status: 'approved' }],
    ['a basis that is not by quantity or by percentage', { basis: 'by_volume' }],
    ['a version by quantity without a base batch', { basis: 'by_quantity' }],
    ['a version by percentage with a base batch', { batchQuantity: '1000' }],
    ['a base batch of zero', { ...byQuantity, batchQuantity: '0' }],
    ['a version number of 0', { versionNumber: 0 }],
  ])('#1489 TC4 refuses %s', async (_name, version) => {
    await expectPostgres(CHECK_VIOLATION, () =>
      asAuthor((tx) => insertVersion(tx, home(), version)),
    );
  });

  it('#1489 TC5 reads the figures and the link of a line back exactly', async () => {
    const [stored] = await asAuthor(async (tx) => {
      const recipeVersionId = await insertVersion(tx, home(), byQuantity);
      const lineId = await insertLine(tx, home(), {
        ...quantityLine,
        recipeVersionId,
        quantityValue: '0.000001',
        linkAttributeKey: 'density',
        linkRule: 'multiply',
      });
      return tx.select().from(recipeLine).where(eq(recipeLine.id, lineId));
    });
    expect(stored).toMatchObject({
      quantityValue: '0.000001',
      quantityUnit: 'KGM',
      percentage: null,
      linkAttributeKey: 'density',
      linkRule: 'multiply',
    });
  });

  it('#1489 TC5 refuses a line of another basis than its version', async () => {
    await expectPostgres(FOREIGN_KEY_VIOLATION, () =>
      asAuthor(async (tx) => {
        const recipeVersionId = await insertVersion(tx, home());
        await insertLine(tx, home(), { ...quantityLine, recipeVersionId });
      }),
    );
  });

  it.each<[string, Omit<NewLine, 'recipeVersionId'>]>([
    ['a percentage and a quantity', { quantityValue: '1', quantityUnit: 'KGM' }],
    ['neither a percentage nor a quantity', { percentage: null }],
    ['a percentage above 100', { percentage: '100.000001' }],
    ['a percentage of zero', { percentage: '0' }],
    ['a tolerance under it above 100', { underPercent: '101' }],
    ['a link attribute without a rule', { linkAttributeKey: 'density' }],
    ['a link rule without an attribute', { linkRule: 'divide' }],
    ['another link rule', { linkAttributeKey: 'density', linkRule: 'add' }],
    ['an empty stage', { stage: '' }],
  ])('#1489 TC5 refuses a line with %s', async (_name, line) => {
    await expectPostgres(CHECK_VIOLATION, () =>
      asAuthor(async (tx) => {
        await insertLine(tx, home(), { ...line, recipeVersionId: await insertVersion(tx, home()) });
      }),
    );
  });

  it('#1489 TC6 refuses a second balance line on a version', async () => {
    const recipeVersionId = await asAuthor(async (tx) => {
      const versionId = await insertVersion(tx, home());
      await insertLine(tx, home(), { recipeVersionId: versionId, isBalance: true });
      await insertLine(tx, home(), { recipeVersionId: versionId, lineNumber: 2 });
      return versionId;
    });
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asAuthor((tx) => insertLine(tx, home(), { recipeVersionId, lineNumber: 3, isBalance: true })),
    );
  });

  const versionWithMainOutput = (itemId: string) =>
    asAuthor(async (tx) => {
      const recipeVersionId = await insertVersion(tx, home());
      await insertOutput(tx, home(), { recipeVersionId, itemId });
      return recipeVersionId;
    });

  it('#1489 refuses a second main output on a version', async () => {
    const recipeVersionId = await versionWithMainOutput(uuidv7());
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asAuthor((tx) => insertOutput(tx, home(), { recipeVersionId, outputNumber: 2 })),
    );
  });

  it('#1489 refuses an item that is an output of the version already', async () => {
    const itemId = uuidv7();
    const recipeVersionId = await versionWithMainOutput(itemId);
    await expectPostgres(UNIQUE_VIOLATION, () =>
      asAuthor((tx) =>
        insertOutput(tx, home(), { recipeVersionId, outputNumber: 2, role: 'co_product', itemId }),
      ),
    );
  });

  it.each<[string, Omit<NewOutput, 'recipeVersionId'>]>([
    ['another role', { role: 'packed' }],
    ['nothing expected', { expectedPercent: null }],
    [
      'an expected quantity on a version by percentage',
      { expectedPercent: null, expectedValue: '5', expectedUnit: 'KGM' },
    ],
    ['an expected percentage of zero', { expectedPercent: '0' }],
  ])('#1489 refuses an output with %s', async (_name, output) => {
    await expectPostgres(CHECK_VIOLATION, () =>
      asAuthor(async (tx) => {
        const recipeVersionId = await insertVersion(tx, home());
        await insertOutput(tx, home(), { ...output, recipeVersionId });
      }),
    );
  });
});
