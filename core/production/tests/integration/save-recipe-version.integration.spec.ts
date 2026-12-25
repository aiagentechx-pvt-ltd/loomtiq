import { asc, eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import { overwriteDraft } from '../../infra/recipe-repository';
import { recipe, recipeLine, recipeOutput, recipeVersion } from '../../infra/schema';
import {
  author,
  byPercentage,
  byQuantity,
  items,
  ports,
  recipes,
  refusalOf,
  requestBy,
  saveBody,
  variants,
} from './recipe-command-fixture';
import { asPlanner } from './order-fixture';
import { database, home, otherTenant } from './recipe-fixture';

const save = (body: object, user: SeededUser = author()) =>
  recipes().saveVersion(requestBy(user), body);

const saved = async (body: object, user: SeededUser = author()) => (await save(body, user)).data;

const storedVersions = (user = author()) =>
  asUser(database, user, (tx) =>
    tx.select().from(recipeVersion).orderBy(asc(recipeVersion.versionNumber)),
  );

const partsOf = (versionId: string) =>
  asPlanner(async (tx) => ({
    lines: await tx
      .select()
      .from(recipeLine)
      .where(eq(recipeLine.recipeVersionId, versionId))
      .orderBy(asc(recipeLine.lineNumber)),
    outputs: await tx
      .select()
      .from(recipeOutput)
      .where(eq(recipeOutput.recipeVersionId, versionId)),
  }));

const setStatus = (versionId: string, status: 'published' | 'retired') =>
  asPlanner((tx) =>
    tx.update(recipeVersion).set({ status }).where(eq(recipeVersion.id, versionId)),
  );

/** Another person of the same tenant, with the rights to write recipes. */
function colleague(): SeededUser {
  const [found] = home().users.branch;
  if (!found) {
    throw new Error('the fixture needs a second user');
  }
  return found;
}

const overDraft = (
  first: { recipeId: string; recipeVersionId: string; version: number },
  expectedVersion = first.version,
) => ({
  kind: 'existing',
  recipeId: first.recipeId,
  draft: { recipeVersionId: first.recipeVersionId, expectedVersion },
});

describe('saving a recipe version', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#1495 TC1 stores a draft with its lines, its outputs and who wrote it', async () => {
    const first = await saved(saveBody());
    expect(first).toMatchObject({ versionNumber: 1, version: 1 });
    expect(await storedVersions()).toMatchObject([
      {
        id: first.recipeVersionId,
        recipeId: first.recipeId,
        status: 'draft',
        basis: 'by_percentage',
        batchUnit: 'KGM',
        batchQuantity: null,
        createdBy: author().id,
        createdByName: author().email,
      },
    ]);
    const { lines, outputs } = await partsOf(first.recipeVersionId);
    expect(lines).toMatchObject([
      { lineNumber: 1, itemId: items.binder.id, percentage: '60.000000', stage: 'Grind' },
      { lineNumber: 2, itemId: items.filler.id, percentage: '40.000000', isBalance: true },
    ]);
    expect(outputs).toMatchObject([
      { outputNumber: 1, role: 'main', itemId: items.made.id, expectedPercent: '98.500000' },
    ]);
  });

  it('#1495 TC1 writes the recipe, the version, each line and each output to the audit', async () => {
    await save(saveBody());
    const records = await asPlanner((tx) =>
      tx
        .selectDistinct({ entity: auditEntryProbe.entity, id: auditEntryProbe.entityId })
        .from(auditEntryProbe),
    );
    const entities = records.map(({ entity }) => entity).sort();
    expect(entities).toEqual([
      'recipe',
      'recipe_line',
      'recipe_line',
      'recipe_output',
      'recipe_version',
    ]);
  });

  it('#1495 TC2 gives a repeated save its first result, and refuses its id for another payload', async () => {
    const body = saveBody();
    const first = await saved(body);
    expect(await saved(body)).toEqual(first);
    expect(await storedVersions()).toHaveLength(1);
    const otherPayload = saveBody({ ...byQuantity, commandId: body.commandId });
    expect(await refusalOf(save(otherPayload))).toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  describe.each(['published', 'retired'] as const)('a %s version', (status) => {
    async function versionInStatus() {
      const first = await saved(saveBody());
      await setStatus(first.recipeVersionId, status);
      return first;
    }

    it('#1495 TC3 is not written over by a save', async () => {
      const first = await versionInStatus();
      const change = saveBody({ ...byQuantity, recipe: overDraft(first) });
      expect(await refusalOf(save(change))).toMatchObject({ code: 'recipe_version_not_draft' });
    });

    it('#1495 TC3 keeps its lines and outputs in the repository', async () => {
      const first = await versionInStatus();
      const before = await partsOf(first.recipeVersionId);
      const outcome = await asPlanner((tx) =>
        overwriteDraft(tx, {
          id: first.recipeVersionId,
          readVersion: first.version,
          content: {
            basis: 'by_percentage',
            batchQuantity: null,
            batchUnit: 'GRM',
            lines: [],
            outputs: [],
          },
          stamp: { tenantId: home().id, actorId: author().id, at: new Date(), version: 1 },
        }),
      );
      expect(outcome).toBe('refused');
      expect(await partsOf(first.recipeVersionId)).toEqual(before);
    });

    it('#1495 TC3 takes a change as the next version', async () => {
      const first = await versionInStatus();
      const next = await saved(
        saveBody({ recipe: { kind: 'existing', recipeId: first.recipeId } }),
      );
      expect(next).toMatchObject({ versionNumber: 2 });
      expect(await storedVersions()).toMatchObject([{ status }, { status: 'draft' }]);
    });
  });

  it('#1495 TC4 lets the author write the draft over, on the other basis too', async () => {
    const first = await saved(saveBody());
    const again = await saved(saveBody({ ...byQuantity, recipe: overDraft(first) }));
    expect(again).toMatchObject({
      recipeVersionId: first.recipeVersionId,
      versionNumber: 1,
      version: 2,
    });
    expect(await storedVersions()).toMatchObject([
      { basis: 'by_quantity', batchQuantity: '10.000000', version: 2 },
    ]);
    const { lines, outputs } = await partsOf(first.recipeVersionId);
    expect(lines).toMatchObject([{ quantityValue: '5.000000', percentage: null }]);
    expect(outputs).toMatchObject([{ expectedValue: '9.000000', expectedPercent: null }]);
  });

  it('#1495 TC4 audits what the author changed, and nothing for a figure that stayed', async () => {
    const first = await saved(saveBody(byQuantity));
    const baseBatch = { value: '10.0', unit: 'GRM' };
    await save(saveBody({ ...byQuantity, baseBatch, recipe: overDraft(first) }));
    const entries = await asPlanner((tx) => tx.select().from(auditEntryProbe));
    const updates = entries.filter(({ action }) => action === 'update');
    expect(updates.filter(({ fieldName }) => fieldName !== 'write_outcome')).toMatchObject([
      { entity: 'recipe_version', fieldName: 'batch_unit', beforeValue: 'KGM', afterValue: 'GRM' },
    ]);
    const deleted = entries.filter(({ action }) => action === 'delete');
    expect(new Set(deleted.map(({ entity }) => entity))).toEqual(
      new Set(['recipe_line', 'recipe_output']),
    );
  });

  it('#1495 TC4 refuses the author a draft that was saved since it was read', async () => {
    const first = await saved(saveBody());
    await save(saveBody({ recipe: overDraft(first) }));
    expect(await refusalOf(save(saveBody({ recipe: overDraft(first) })))).toMatchObject({
      code: 'WRITE-003',
      conflict: { version: 2, changedBy: { displayName: author().email } },
    });
  });

  it('#1495 TC4 starts a new version when anyone else saves, and leaves the draft', async () => {
    const first = await saved(saveBody());
    const other = await saved(saveBody({ ...byQuantity, recipe: overDraft(first) }), colleague());
    expect(other).toMatchObject({ recipeId: first.recipeId, versionNumber: 2, version: 1 });
    expect(await storedVersions()).toMatchObject([
      { createdBy: author().id, basis: 'by_percentage', version: 1 },
      { createdBy: colleague().id, basis: 'by_quantity' },
    ]);
  });

  it('#1495 numbers two versions that are saved at the same time one after the other', async () => {
    const { recipeId } = await saved(saveBody());
    const both = await Promise.all(
      [1, 2].map(() => saved(saveBody({ recipe: { kind: 'existing', recipeId } }))),
    );
    expect(both.map(({ versionNumber }) => versionNumber).sort()).toEqual([2, 3]);
  });

  it('#1495 keeps one recipe for an item and variant', async () => {
    await save(saveBody());
    expect(await refusalOf(save(saveBody()))).toMatchObject({ code: 'recipe_already_exists' });
    const ofVariant = {
      recipe: { kind: 'new', outputItemId: items.made.id, outputVariantId: variants.ofMade.id },
      outputs: [
        {
          role: 'main',
          itemId: items.made.id,
          variantId: variants.ofMade.id,
          expected: { kind: 'share', percent: '100' },
        },
      ],
    };
    expect(await saved(saveBody(ofVariant))).toMatchObject({ versionNumber: 1 });
  });

  it('#1495 takes ids in capitals as the same ids', async () => {
    const [main] = byPercentage.outputs;
    const outputs = [{ ...main, itemId: items.made.id.toUpperCase() }];
    const { recipeId } = await saved(saveBody());
    const again = saveBody({ recipe: { kind: 'existing', recipeId }, outputs });
    expect(await saved(again)).toMatchObject({ versionNumber: 2 });
  });

  it.each([
    ['an inactive item', { itemId: items.retired.id }],
    ['an item that does not exist', { itemId: uuidv7() }],
    ['a variant of another item', { itemId: items.filler.id, variantId: variants.ofBinder.id }],
  ])('#1495 TC6 refuses a line with %s', async (_name, named) => {
    const [first, second] = byPercentage.lines;
    const lines = [first, { ...second, ...named }];
    expect(await refusalOf(save(saveBody({ lines })))).toMatchObject({
      code: 'recipe_item_inactive',
      fields: [{ field: 'lines.1.itemId' }],
    });
    expect(await storedVersions()).toEqual([]);
  });

  it('#1495 TC6 refuses an output with an inactive variant', async () => {
    const [main] = byPercentage.outputs;
    const outputs = [{ ...main, variantId: variants.retiredOfMade.id }];
    expect(await refusalOf(save(saveBody({ outputs })))).toMatchObject({
      code: 'recipe_item_inactive',
      fields: [{ field: 'outputs.0.itemId' }],
    });
  });

  it('#1495 refuses a main output that is not the item of the recipe', async () => {
    const recipeOfBinder = { kind: 'new', outputItemId: items.binder.id };
    expect(await refusalOf(save(saveBody({ recipe: recipeOfBinder })))).toMatchObject({
      code: 'recipe_main_output_mismatch',
    });
    expect(await asPlanner((tx) => tx.select().from(recipe))).toEqual([]);
  });

  it('#1495 TC6 shows another tenant neither the recipe nor its versions', async () => {
    const first = await saved(saveBody());
    const stranger = otherTenant().users.corporate;
    expect(await storedVersions(stranger)).toEqual([]);
    expect(await refusalOf(save(saveBody({ recipe: overDraft(first) }), stranger))).toMatchObject({
      code: 'recipe_not_found',
    });
  });

  it('#1495 refuses a draft of another recipe', async () => {
    const first = await saved(saveBody());
    const [main] = byPercentage.outputs;
    const ofBinder = await saved(
      saveBody({
        recipe: { kind: 'new', outputItemId: items.binder.id },
        lines: [{ ...byPercentage.lines[0], itemId: items.filler.id, percentage: '100' }],
        outputs: [{ ...main, itemId: items.binder.id }],
      }),
    );
    const mixed = { ...overDraft(first), recipeId: ofBinder.recipeId };
    const body = saveBody({ recipe: mixed, outputs: [{ ...main, itemId: items.binder.id }] });
    expect(await refusalOf(save(body))).toMatchObject({ code: 'recipe_version_not_found' });
  });

  it('#1495 TC6 needs the right to write recipes', async () => {
    const viewer = requestBy(author(), ['production.recipe.view']);
    await expect(recipes().saveVersion(viewer, saveBody())).rejects.toThrow(
      'production.recipe.save',
    );
    expect(await storedVersions()).toEqual([]);
  });

  it('#1495 names the port the host did not wire', async () => {
    const withoutItems = recipes({}).saveVersion(requestBy(author()), saveBody());
    expect(await refusalOf(withoutItems)).toMatchObject({
      code: 'port_not_wired',
      fields: [{ field: 'port', message: expect.stringContaining('lookupItems') }],
    });
  });

  it('#1495 needs no port for variants when none is named', async () => {
    const { lookupItems } = ports;
    const saving = recipes({ lookupItems }).saveVersion(requestBy(author()), saveBody());
    expect((await saving).data).toMatchObject({ versionNumber: 1 });
  });
});
