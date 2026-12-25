import {
  recipeErrors,
  recipeListQuerySchema,
  recipePageSchema,
  recipeSchema,
  type Recipe,
  type RecipePage,
} from '@loomtiq/contracts';
import {
  holdRecipe,
  newestVersions,
  pageRecipes,
  partsOf,
  versionsOf,
} from '../infra/recipe-queries';
import type {
  RecipeLineRow,
  RecipeOutputRow,
  RecipeRow,
  RecipeVersionRow,
  VersionParts,
} from '../infra/recipe-repository';
import { lookUpItems, namesIn, type NamesIn } from './item-lookup';
import { lastIdOf, pageTokenOf } from './page-token';
import { plainFigure } from './plain-figure';
import { parseRequest, readInScope, type ProductionReader } from './reader';
import { ProductionRefusal } from './refusal';

const outputOf = ({ outputItemId, outputVariantId }: RecipeRow) => ({
  itemId: outputItemId,
  variantId: outputVariantId,
});

const versionRefOf = ({ id, versionNumber }: RecipeVersionRow) => ({
  recipeVersionId: id,
  versionNumber,
});

/** One page of recipes, each with its newest version and the newest that orders may use. */
export async function readRecipes(reader: ProductionReader, query: unknown): Promise<RecipePage> {
  const { pageSize, pageToken, ...filters } = parseRequest(recipeListQuerySchema, query);
  const olderThan = lastIdOf(pageToken);
  return readInScope(reader, async (tx) => {
    const found = await pageRecipes(tx, { ...filters, olderThan, limit: pageSize + 1 });
    const page = found.slice(0, pageSize);
    const recipeIds = page.map(({ id }) => id);
    const newest = await newestVersions(tx, recipeIds);
    const published = await newestVersions(tx, recipeIds, 'published');
    const nameOf = namesIn(await lookUpItems(tx, reader.ports, page.map(outputOf)));
    const last = page.at(-1);
    return recipePageSchema.parse({
      rows: page.map((row) => {
        const { item, variant } = nameOf(outputOf(row));
        const newestVersion = newest.get(row.id);
        const publishedVersion = published.get(row.id);
        return {
          recipeId: row.id,
          outputItem: item,
          outputVariant: variant,
          newestVersion: newestVersion && {
            ...versionRefOf(newestVersion),
            status: newestVersion.status,
          },
          publishedVersion: publishedVersion ? versionRefOf(publishedVersion) : null,
        };
      }),
      nextPageToken: found.length > pageSize && last ? pageTokenOf(last.id) : null,
    });
  });
}

const quantityOf = (value: string | null, unit: string | null) =>
  value === null ? null : { value: plainFigure(value), unit };

const lineView = (line: RecipeLineRow, nameOf: NamesIn) => ({
  lineNo: line.lineNumber,
  ...nameOf(line),
  stage: line.stage,
  tolerance: {
    underPercent: plainFigure(line.underPercent),
    overPercent: plainFigure(line.overPercent),
  },
  linkAttributeKey: line.linkAttributeKey,
  linkRule: line.linkRule,
  quantity: quantityOf(line.quantityValue, line.quantityUnit),
  percentage: plainFigure(line.percentage),
  balance: line.isBalance,
});

const outputView = (output: RecipeOutputRow, nameOf: NamesIn) => ({
  role: output.role,
  ...nameOf(output),
  expected:
    output.expectedPercent === null
      ? { kind: 'quantity', quantity: quantityOf(output.expectedValue, output.expectedUnit) }
      : { kind: 'share', percent: plainFigure(output.expectedPercent) },
});

/** Has the figures of both bases. The contract's schema keeps those of the version's own. */
const versionView = (row: RecipeVersionRow, parts: VersionParts, nameOf: NamesIn) => ({
  ...versionRefOf(row),
  version: row.version,
  status: row.status,
  createdBy: { id: row.createdBy, name: row.createdByName },
  createdAt: row.createdAt.toISOString(),
  basis: row.basis,
  baseBatch: quantityOf(row.batchQuantity, row.batchUnit),
  batchUnit: row.batchUnit,
  lines: parts.lines
    .filter(({ recipeVersionId }) => recipeVersionId === row.id)
    .map((line) => lineView(line, nameOf)),
  outputs: parts.outputs
    .filter(({ recipeVersionId }) => recipeVersionId === row.id)
    .map((output) => outputView(output, nameOf)),
});

/** One recipe with every version, the newest first. */
export async function readRecipe(reader: ProductionReader, params: unknown): Promise<Recipe> {
  const { recipeId } = parseRequest(recipeSchema.pick({ recipeId: true }), params);
  return readInScope(reader, async (tx) => {
    const found = await holdRecipe(tx, recipeId);
    if (found === null) {
      throw new ProductionRefusal(recipeErrors.recipeNotFound, 'recipeId', recipeId);
    }
    const versions = await versionsOf(tx, recipeId);
    const parts = await partsOf(
      tx,
      versions.map(({ id }) => id),
    );
    const made = outputOf(found);
    const named = [made, ...parts.lines, ...parts.outputs];
    const nameOf = namesIn(await lookUpItems(tx, reader.ports, named));
    const { item, variant } = nameOf(made);
    return recipeSchema.parse({
      recipeId,
      outputItem: item,
      outputVariant: variant,
      versions: versions.map((row) => versionView(row, parts, nameOf)),
    });
  });
}
