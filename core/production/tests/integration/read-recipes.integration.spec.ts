import { setTimeout } from 'node:timers/promises';
import { recipePageSchema, recipeSchema } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { asPlanner } from './order-fixture';
import {
  author,
  byQuantity,
  items,
  ports,
  recipes,
  refusalOf,
  requestBy,
  saveBody,
  variants,
} from './recipe-command-fixture';
import {
  database,
  home,
  insertLine,
  insertOutput,
  insertRecipe,
  insertVersion,
  otherTenant,
  type NewVersion,
} from './recipe-fixture';

let counting: CountingDatabase;

beforeAll(() => {
  counting = countingDatabase(database.appUrl, 2);
});

afterAll(async () => {
  await counting.end();
});

beforeEach(async () => {
  await database.reset();
});

const listed = async (query: object = {}, db?: AppDatabase) => {
  const reply = await recipes(ports, db).list(requestBy(author()), query);
  return recipePageSchema.parse(reply.data);
};

const opened = async (recipeId: string, db?: AppDatabase) => {
  const reply = await recipes(ports, db).detail(requestBy(author()), { recipeId });
  return recipeSchema.parse(reply.data);
};

/** A recipe for an item, with one version of each status named, from version 1 up. */
const recipeOf = (outputItemId: string, statuses: readonly string[]) =>
  asPlanner(async (tx) => {
    const recipeId = await insertRecipe(tx, home(), { outputItemId });
    for (const [index, status] of statuses.entries()) {
      await insertFullVersion(tx, { recipeId, versionNumber: index + 1, status });
    }
    return recipeId;
  });

async function insertFullVersion(tx: AppDatabase, change: NewVersion) {
  const recipeVersionId = await insertVersion(tx, home(), change);
  await insertLine(tx, home(), { recipeVersionId, itemId: items.binder.id });
  await insertOutput(tx, home(), { recipeVersionId, itemId: items.made.id });
}

const waited = async (milliseconds: number) => {
  await setTimeout(milliseconds);
  return 'still waiting';
};

const idsOf = ({ rows }: { rows: readonly { recipeId: string }[] }) =>
  rows.map(({ recipeId }) => recipeId);

describe('the recipe list', () => {
  it('#1497 TC1 shows each recipe with its item, its newest version and the one orders may use', async () => {
    const withDraft = await recipeOf(items.made.id, ['published', 'published', 'draft']);
    const neverPublished = await recipeOf(items.liquid.id, ['draft']);
    const { rows, nextPageToken } = await listed();
    expect(nextPageToken).toBeNull();
    expect(rows).toMatchObject([
      {
        recipeId: neverPublished,
        outputItem: { code: 'LIQUID' },
        newestVersion: { versionNumber: 1, status: 'draft' },
        publishedVersion: null,
      },
      {
        recipeId: withDraft,
        outputItem: { id: items.made.id, code: 'MADE', name: 'Item MADE' },
        outputVariant: null,
        newestVersion: { versionNumber: 3, status: 'draft' },
        publishedVersion: { versionNumber: 2 },
      },
    ]);
  });

  it('#1497 TC2 filters by the item and by the status of any version', async () => {
    const made = await recipeOf(items.made.id, ['published', 'draft']);
    const liquid = await recipeOf(items.liquid.id, ['retired']);
    expect(idsOf(await listed({ outputItemId: items.made.id }))).toEqual([made]);
    expect(idsOf(await listed({ status: 'published' }))).toEqual([made]);
    expect(idsOf(await listed({ status: 'retired' }))).toEqual([liquid]);
    const neither = await listed({ outputItemId: items.liquid.id, status: 'draft' });
    expect(neither).toEqual({ rows: [], nextPageToken: null });
  });

  it('#1497 pages through every recipe once', async () => {
    const oldest = await recipeOf(items.made.id, ['draft']);
    const middle = await recipeOf(items.liquid.id, ['draft']);
    const newest = await recipeOf(items.filler.id, ['draft']);
    const first = await listed({ pageSize: 2 });
    expect(idsOf(first)).toEqual([newest, middle]);
    const second = await listed({ pageSize: 2, pageToken: first.nextPageToken });
    expect(idsOf(second)).toEqual([oldest]);
    expect(second.nextPageToken).toBeNull();
  });

  it('#1497 refuses a page token and a status that mean nothing', async () => {
    for (const query of [{ pageToken: 'nonsense' }, { status: 'open' }]) {
      const refusal = await refusalOf(recipes().list(requestBy(author()), query));
      expect(refusal).toMatchObject({ code: 'WRITE-001' });
    }
  });

  it('#1497 answers an empty list before the host has wired its lookups', async () => {
    const reply = await recipes({}).list(requestBy(author()), {});
    expect(reply).toEqual({ ['data']: { rows: [], nextPageToken: null } });
  });
});

describe('one recipe', () => {
  it('#1497 TC3 shows every version with its lines, tolerances, stages and outputs', async () => {
    const outputVariantId = variants.ofMade.id;
    const recipeId = await asPlanner(async (tx) => {
      const id = await insertRecipe(tx, home(), { outputItemId: items.made.id, outputVariantId });
      const change = { recipeId: id, status: 'published' };
      const recipeVersionId = await insertVersion(tx, home(), change);
      const share = { recipeVersionId, underPercent: '1', overPercent: '2.5' };
      const binder = { ...share, itemId: items.binder.id, percentage: '60', stage: 'Grind' };
      const filler = { ...share, itemId: items.retired.id, percentage: '40', isBalance: true };
      await insertLine(tx, home(), { ...filler, lineNumber: 2 });
      await insertLine(tx, home(), binder);
      const expectedPercent = '98.5';
      const made = { itemId: items.made.id, variantId: outputVariantId, expectedPercent };
      await insertOutput(tx, home(), { recipeVersionId, ...made });
      return id;
    });
    const recipe = { kind: 'existing', recipeId };
    const [output] = byQuantity.outputs;
    await recipes().saveVersion(requestBy(author()), {
      commandId: uuidv7(),
      recipe,
      ...byQuantity,
      outputs: [{ ...output, variantId: outputVariantId }],
    });

    const { outputItem, outputVariant, versions } = await opened(recipeId);
    expect(outputItem.code).toBe('MADE');
    expect(outputVariant).toEqual({ id: outputVariantId, code: 'V1', label: 'Variant 1' });
    expect(versions).toMatchObject([
      {
        versionNumber: 2,
        version: 1,
        status: 'draft',
        basis: 'by_quantity',
        createdBy: { id: author().id, name: author().email },
        baseBatch: { value: '10', unit: 'KGM' },
        lines: [{ item: { code: 'BINDER' }, quantity: { value: '5', unit: 'KGM' } }],
        outputs: [{ expected: { kind: 'quantity', quantity: { value: '9', unit: 'KGM' } } }],
      },
      {
        versionNumber: 1,
        status: 'published',
        basis: 'by_percentage',
        batchUnit: 'KGM',
        lines: [
          {
            lineNo: 1,
            item: { code: 'BINDER' },
            stage: 'Grind',
            percentage: '60',
            balance: false,
            tolerance: { underPercent: '1', overPercent: '2.5' },
          },
          { lineNo: 2, item: { code: 'RETIRED' }, stage: null, percentage: '40', balance: true },
        ],
        outputs: [{ role: 'main', expected: { kind: 'share', percent: '98.5' } }],
      },
    ]);
  });

  it('#1497 TC5 is not found by another tenant, and neither is it in their list', async () => {
    const recipeId = await recipeOf(items.made.id, ['draft']);
    const stranger = requestBy(otherTenant().users.corporate);
    expect(await refusalOf(recipes().detail(stranger, { recipeId }))).toMatchObject({
      code: 'recipe_not_found',
    });
    const reply = await recipes().list(stranger, {});
    expect(reply.data.rows).toEqual([]);
  });

  it('#1497 is read whole while its author saves the draft on the other basis', async () => {
    const recipeId = await recipeOf(items.made.id, []);
    const save = async (draft: object | null, content: object = {}) => {
      const body = saveBody({ recipe: { kind: 'existing', recipeId, draft }, ...content });
      return (await recipes().saveVersion(requestBy(author()), body)).data;
    };
    const { recipeVersionId, version } = await save(null);
    let saving: Promise<unknown> = Promise.resolve();
    const holding = {
      ...ports,
      lookupItems: async (tx: AppDatabase, ids: readonly string[]) => {
        saving = save({ recipeVersionId, expectedVersion: version }, byQuantity);
        const first = await Promise.race([saving.then(() => 'saved'), waited(200)]);
        expect(first).toBe('still waiting');
        return ports.lookupItems(tx, ids);
      },
    };
    const reply = await recipes(holding).detail(requestBy(author()), { recipeId });
    expect(reply.data.versions).toMatchObject([{ version: 1, basis: 'by_percentage' }]);
    await saving;
    expect((await opened(recipeId)).versions).toMatchObject([{ version: 2, basis: 'by_quantity' }]);
  });

  it('#1497 refuses an id that is none', async () => {
    const refusal = await refusalOf(recipes().detail(requestBy(author()), { recipeId: 'one' }));
    expect(refusal).toMatchObject({ code: 'WRITE-001' });
  });

  it('#1497 TC6 takes as many statements for ten versions as for one, and so does the list', async () => {
    const statementsOf = async (read: () => Promise<unknown>) => {
      counting.reset();
      await read();
      return counting.statements();
    };
    const single = await recipeOf(items.made.id, ['published']);
    const forOne = await statementsOf(() => opened(single, counting.db));
    const listForOne = await statementsOf(() => listed({}, counting.db));
    const many = await recipeOf(items.liquid.id, Array<string>(10).fill('published'));
    expect(await statementsOf(() => opened(many, counting.db))).toBe(forOne);
    expect(await statementsOf(() => listed({}, counting.db))).toBe(listForOne);
  });
});
